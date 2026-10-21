-- =============================================================================
-- files: file rows (upload intents -> ready -> deleted), storage buckets and object policies,
-- tenant RLS, files_finalize (atomic status flip + FileUploaded) and files_quota_used.
-- See docs/modules/files.md and ADR-0120.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Allowed content types and their caps. Same matrix as the application layer (defence in depth):
-- images 10 MB, pdf 25 MB, csv/xlsx 50 MB. Null means "not allowed", which the table check rejects.
-- -----------------------------------------------------------------------------
create or replace function app.files_max_bytes(p_content_type text) returns bigint
language sql immutable as $$
  select case lower(p_content_type)
    when 'image/jpeg' then 10485760::bigint
    when 'image/png' then 10485760::bigint
    when 'image/webp' then 10485760::bigint
    when 'image/avif' then 10485760::bigint
    when 'application/pdf' then 26214400::bigint
    when 'text/csv' then 52428800::bigint
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 52428800::bigint
    else null::bigint
  end
$$;
revoke all on function app.files_max_bytes(text) from public;
grant execute on function app.files_max_bytes(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Table
-- -----------------------------------------------------------------------------
create table public.files (
  id uuid primary key default gen_random_uuid(),
  -- organization files: organization_id set, owner_user_id null.
  -- user files (avatar, claim_upload): owner_user_id set; organization_id names the business a claim targets.
  organization_id uuid references public.organizations (id) on delete cascade,
  owner_user_id uuid references auth.users (id) on delete cascade,
  bucket text not null check (bucket in ('public-media', 'private-docs')),
  path text not null unique
    check (length(path) <= 512 and path ~ '^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)*$'),
  content_type text not null,
  -- declared size while pending (quota reservation), storage-reported size once ready
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  visibility text not null check (visibility in ('public', 'private')),
  purpose text not null check (purpose in (
    'logo', 'product_image', 'avatar', 'invoice_pdf', 'claim_upload', 'verification_doc',
    'receipt', 'prize_image', 'import', 'export', 'other')),
  status text not null default 'pending' check (status in ('pending', 'ready', 'deleted')),
  -- every file has an owner: 'organization'/'user' by default, a module entity once attached
  owner_type text not null check (owner_type ~ '^[a-z][a-z0-9_]{1,39}$'),
  owner_id text not null check (length(owner_id) between 1 and 128),
  checksum text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  constraint files_owner_present check (organization_id is not null or owner_user_id is not null),
  constraint files_user_purposes check ((owner_user_id is not null) = (purpose in ('avatar', 'claim_upload'))),
  constraint files_bucket_matches_visibility
    check (bucket = case visibility when 'public' then 'public-media' else 'private-docs' end),
  constraint files_content_type_allowed check (app.files_max_bytes(content_type) is not null),
  constraint files_size_within_cap check (size_bytes <= app.files_max_bytes(content_type)),
  constraint files_deleted_consistent check ((status = 'deleted') = (deleted_at is not null))
);
comment on table public.files is 'Stored objects: an upload intent (pending) that becomes ready once the bytes are confirmed; soft-deleted until the purge job removes bytes and row.';
comment on column public.files.path is 'Object key inside the bucket: <organization_id>/<purpose>/<file_id>.<ext> or users/<user_id>/<purpose>/<file_id>.<ext>.';
comment on column public.files.owner_type is 'Entity type the file is attached to (organization, user, product, invoice, ...).';

-- explain: ListFilesForOwner filters one owner and pages by (created_at desc, id desc).
create index files_organization_owner_idx on public.files (organization_id, owner_type, owner_id, created_at desc, id desc);
create index files_owner_user_id_idx on public.files (owner_user_id) where owner_user_id is not null;
-- explain: files_quota_used sums live organization-owned rows only; the partial index covers exactly those.
create index files_quota_idx on public.files (organization_id) include (size_bytes)
  where owner_user_id is null and deleted_at is null and status in ('pending', 'ready');
-- explain: the purge job lists soft-deleted rows older than the grace period, oldest first.
create index files_purge_idx on public.files (deleted_at) where status = 'deleted';
create index files_organization_purpose_idx on public.files (organization_id, purpose, created_at desc) where deleted_at is null;

select app.add_standard_triggers('public.files');

-- -----------------------------------------------------------------------------
-- Write predicate shared by RLS, storage policies and files_finalize.
-- User files are written by their owner only; organization files by members holding file.upload.
-- -----------------------------------------------------------------------------
create or replace function app.files_writable(p_org uuid, p_owner_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_owner_user is not null then p_owner_user = auth.uid()
    when p_org is not null then app.has_permission(p_org, 'file.upload')
    else false
  end
$$;

-- A storage object may be written only while a pending intent row names its bucket and path and the
-- caller may write that row. Ties every byte in a bucket to a validated intent.
create or replace function app.files_object_writable(p_bucket text, p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.files f
    where f.bucket = p_bucket and f.path = p_path and f.status = 'pending' and f.deleted_at is null
      and app.files_writable(f.organization_id, f.owner_user_id)
  )
$$;
revoke all on function app.files_writable(uuid, uuid), app.files_object_writable(text, text) from public;
grant execute on function app.files_writable(uuid, uuid), app.files_object_writable(text, text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security: members read organization files, owners read their own, public ready files
-- are readable by anyone (their bytes are public anyway), writes need the write predicate.
-- No delete policy: rows are soft-deleted through update; the purge worker (service role) hard-deletes.
-- -----------------------------------------------------------------------------
alter table public.files enable row level security;
-- The foundation grants table privileges to authenticated and service_role only; public ready rows
-- are also readable by anonymous storefront visitors, so anon needs select (RLS still filters rows).
grant select on public.files to anon;

create policy files_select_members on public.files for select to authenticated
  using (
    owner_user_id = auth.uid()
    or (organization_id is not null and app.is_member(organization_id))
    or app.is_platform_admin()
  );
create policy files_select_public on public.files for select to anon, authenticated
  using (visibility = 'public' and status = 'ready' and deleted_at is null);
create policy files_insert_uploaders on public.files for insert to authenticated
  with check (app.files_writable(organization_id, owner_user_id) or app.is_platform_admin());
create policy files_update_uploaders on public.files for update to authenticated
  using (app.files_writable(organization_id, owner_user_id) or app.is_platform_admin())
  with check (app.files_writable(organization_id, owner_user_id) or app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- Storage buckets and object policies. The ephemeral test database has no storage schema, so this
-- block is a no-op there. public-media: bytes readable by anyone. private-docs: no read policy at all,
-- bytes are reachable only through signed URLs created server-side with the service role.
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'files: storage schema absent, skipping buckets and object policies (ephemeral test database)';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('public-media', 'public-media', true, 10485760,
      array['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
    ('private-docs', 'private-docs', false, 52428800,
      array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/pdf', 'text/csv',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
  on conflict (id) do nothing;

  execute $q$ drop policy if exists files_public_media_read on storage.objects $q$;
  execute $q$ create policy files_public_media_read on storage.objects for select to anon, authenticated
    using (bucket_id = 'public-media') $q$;
  execute $q$ drop policy if exists files_objects_insert_intents on storage.objects $q$;
  execute $q$ create policy files_objects_insert_intents on storage.objects for insert to authenticated
    with check (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name)) $q$;
  execute $q$ drop policy if exists files_objects_update_intents on storage.objects $q$;
  execute $q$ create policy files_objects_update_intents on storage.objects for update to authenticated
    using (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name))
    with check (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name)) $q$;
end $$;

-- -----------------------------------------------------------------------------
-- files_finalize: pending -> ready plus FileUploaded in one transaction.
-- Called with the user's JWT (RPC) or by a worker as the service role (auth.uid() is null then).
-- -----------------------------------------------------------------------------
create or replace function public.files_finalize(
  p_file_id uuid,
  p_size bigint,
  p_width integer default null,
  p_height integer default null,
  p_checksum text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_file public.files%rowtype;
  v_max bigint;
begin
  if v_actor is null and coalesce(auth.role(), '') = 'anon' then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if p_size is null or p_size < 0 then
    raise exception 'VALIDATION_FAILED: size must be a non-negative integer';
  end if;
  if (p_width is not null and p_width <= 0) or (p_height is not null and p_height <= 0) then
    raise exception 'VALIDATION_FAILED: dimensions must be positive';
  end if;
  select * into v_file from public.files where id = p_file_id for update;
  if v_file.id is null then
    raise exception 'NOT_FOUND: file % not found', p_file_id;
  end if;
  if v_actor is not null
     and not (app.files_writable(v_file.organization_id, v_file.owner_user_id) or app.is_platform_admin()) then
    raise exception 'FORBIDDEN: file.upload required';
  end if;
  if v_file.status <> 'pending' then
    raise exception 'INVALID_STATE_TRANSITION: % -> ready', v_file.status;
  end if;
  v_max := app.files_max_bytes(v_file.content_type);
  if p_size > v_max then
    raise exception 'FILE_TOO_LARGE: % bytes exceeds % for %', p_size, v_max, v_file.content_type;
  end if;
  update public.files
  set status = 'ready',
      size_bytes = p_size,
      width = p_width,
      height = p_height,
      checksum = p_checksum,
      updated_by = coalesce(v_actor, updated_by)
  where id = p_file_id
  returning * into v_file;
  perform app.append_event(
    'FileUploaded', 1, v_file.organization_id, v_actor,
    jsonb_build_object(
      'organizationId', v_file.organization_id,
      'fileId', v_file.id,
      'ownerType', v_file.owner_type,
      'ownerId', v_file.owner_id,
      'contentType', v_file.content_type,
      'sizeBytes', v_file.size_bytes,
      'visibility', v_file.visibility
    )
  );
  return to_jsonb(v_file);
end $$;
revoke all on function public.files_finalize(uuid, bigint, integer, integer, text) from public;
grant execute on function public.files_finalize(uuid, bigint, integer, integer, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- files_quota_used: bytes of live organization-owned files (pending ones reserve their declared size).
-- -----------------------------------------------------------------------------
create or replace function public.files_quota_used(p_org uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not (app.is_member(p_org) or app.is_platform_admin()) then
    raise exception 'FORBIDDEN: not a member of organization %', p_org;
  end if;
  return coalesce((
    select sum(size_bytes) from public.files
    where organization_id = p_org and owner_user_id is null and deleted_at is null
      and status in ('pending', 'ready')
  ), 0);
end $$;
revoke all on function public.files_quota_used(uuid) from public;
grant execute on function public.files_quota_used(uuid) to authenticated, service_role;
