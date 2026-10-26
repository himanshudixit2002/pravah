-- =============================================================================
-- files: file rows (upload intents -> ready -> deleted), storage buckets and object policies, tenant
-- RLS, the write guard, files_finalize (storage check, organization quota, status flip and FileUploaded
-- in one transaction), files_quota_used and the public lookup files_public_ref.
-- See docs/modules/files.md, ADR-0120 and ADR-0121.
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
revoke all on function app.files_max_bytes(text) from public, anon;
grant execute on function app.files_max_bytes(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Organization storage quota in bytes (null would mean unlimited). Every plan gets the default until
-- billing-plans exposes a storage limit; DEFAULT_STORAGE_QUOTA_BYTES in TypeScript is the same number.
-- files_finalize enforces it, so a client that skips the application cannot store past it.
-- TODO(later-storage-quota-entitlement): read the organization's plan limit here and in StorageQuotaPolicy.
-- -----------------------------------------------------------------------------
create or replace function app.files_quota_limit(p_org uuid) returns bigint
language sql stable as $$
  select 2147483648::bigint
$$;
revoke all on function app.files_quota_limit(uuid) from public, anon, authenticated;
grant execute on function app.files_quota_limit(uuid) to service_role;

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
  -- original name as the client sent it, for display only; storage paths never use it
  file_name text check (file_name is null or (length(file_name) between 1 and 255 and file_name !~ '[[:cntrl:]]')),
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
comment on table public.files is 'Stored objects: an upload intent (pending) that becomes ready once the bytes are confirmed; soft-deleted until the purge job removes bytes and row. Rows are private to their tenant; public bytes are located through files_public_ref.';
comment on column public.files.path is 'Object key inside the bucket: <organization_id>/<purpose>/<file_id>.<ext> or users/<user_id>/<purpose>/<file_id>.<ext>.';
comment on column public.files.owner_type is 'Entity type the file is attached to (organization, user, product, invoice, ...).';
comment on column public.files.file_name is 'Display name supplied by the uploader; never trusted for paths or content type.';

-- explain: ListFilesForOwner filters one owner and pages by (created_at desc, id desc).
create index files_organization_owner_idx on public.files (organization_id, owner_type, owner_id, created_at desc, id desc);
-- explain: the owner branch of files_select_members (owner_user_id = auth.uid()) and the cascade
-- from auth.users; organization files (the bulk of the table) are left out.
create index files_owner_user_id_idx on public.files (owner_user_id) where owner_user_id is not null;
-- explain: files_quota_used and the quota check in files_finalize sum live organization-owned rows
-- only; the partial index covers exactly those.
create index files_quota_idx on public.files (organization_id) include (size_bytes)
  where owner_user_id is null and deleted_at is null and status in ('pending', 'ready');
-- explain: the purge job lists soft-deleted rows older than the grace period, oldest first.
create index files_purge_idx on public.files (deleted_at) where status = 'deleted';
-- explain: the purge job's second pass lists upload intents still pending past their TTL, oldest first.
create index files_pending_idx on public.files (created_at) where status = 'pending';

select app.add_standard_triggers('public.files');

-- -----------------------------------------------------------------------------
-- Write guard (before insert or update, every writer).
-- 1. A file's identity, location and type never change after insert (the application never changes
--    them): re-addressing a claim to another organization, moving a row onto another tenant's path or
--    turning a private file public would each bypass the checks made at insert time.
-- 2. Status follows the state machine for everyone: pending -> ready, pending|ready -> deleted. Deleted
--    is terminal; the purge job hard-deletes.
-- 3. Direct API writes (PostgREST as anon or authenticated; security definer functions such as
--    files_finalize run as their owner instead) may only create pending intents, attach the file
--    (owner_type, owner_id) and soft-delete it. Only files_finalize confirms an upload and records its
--    size, dimensions and checksum, after checking storage and the quota; otherwise a writer could mark
--    bytes nobody verified as ready, or shrink size_bytes to slip under the quota.
-- 4. The writer is stamped from the JWT, so a client cannot record someone else as creator or last
--    editor; the foundation triggers only fill these columns when a write leaves them null. Workers
--    (no JWT) keep what they send.
-- -----------------------------------------------------------------------------
create or replace function app.files_before_write() returns trigger
language plpgsql as $$
declare
  v_api boolean := current_user in ('anon', 'authenticated');
begin
  if tg_op = 'INSERT' then
    if v_api and (new.status <> 'pending' or new.deleted_at is not null or new.width is not null
                  or new.height is not null or new.checksum is not null) then
      raise exception 'VALIDATION_FAILED: a file starts as a pending upload intent; files_finalize confirms it'
        using errcode = '23514';
    end if;
  else
    if (new.id, new.organization_id, new.owner_user_id, new.bucket, new.path, new.content_type,
        new.visibility, new.purpose, new.created_at, new.created_by)
       is distinct from
       (old.id, old.organization_id, old.owner_user_id, old.bucket, old.path, old.content_type,
        old.visibility, old.purpose, old.created_at, old.created_by) then
      raise exception 'VALIDATION_FAILED: a file''s owner, location, type and purpose cannot change'
        using errcode = '23514';
    end if;
    if new.status is distinct from old.status
       and not ((old.status = 'pending' and new.status in ('ready', 'deleted'))
                or (old.status = 'ready' and new.status = 'deleted')) then
      raise exception 'INVALID_STATE_TRANSITION: % -> %', old.status, new.status using errcode = '23514';
    end if;
    if v_api and new.status = 'ready' and old.status <> 'ready' then
      raise exception 'INVALID_STATE_TRANSITION: % -> ready (only files_finalize confirms an upload)', old.status
        using errcode = '23514';
    end if;
    if v_api and (new.size_bytes, new.width, new.height, new.checksum, new.file_name)
                 is distinct from (old.size_bytes, old.width, old.height, old.checksum, old.file_name) then
      raise exception 'VALIDATION_FAILED: only files_finalize records an upload''s size, dimensions and checksum'
        using errcode = '23514';
    end if;
  end if;
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
    end if;
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;
revoke all on function app.files_before_write() from public, anon, authenticated;
-- Fires before the foundation's public_files_* triggers (alphabetical), which then find the columns set.
create trigger files_before_write before insert or update on public.files
  for each row execute function app.files_before_write();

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
-- caller may write that row (platform admins may write any). Ties every byte in a bucket to a
-- validated intent.
create or replace function app.files_object_writable(p_bucket text, p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.files f
    where f.bucket = p_bucket and f.path = p_path and f.status = 'pending' and f.deleted_at is null
      and (app.files_writable(f.organization_id, f.owner_user_id) or app.is_platform_admin())
  )
$$;
-- Insert predicate: the write predicate plus one rule for user files addressed to a business (claim
-- uploads): the organization must exist and be active, so a signed-in user cannot park files under an
-- arbitrary, closed or guessed organization id. The security definer bypasses organizations' own RLS.
-- The write guard above keeps a later update from re-addressing the row.
create or replace function app.files_insertable(p_org uuid, p_owner_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.files_writable(p_org, p_owner_user)
    and (
      p_owner_user is null or p_org is null
      or exists (select 1 from public.organizations o where o.id = p_org and o.status = 'active' and o.deleted_at is null)
    )
$$;
-- Policies run as the caller, so authenticated needs execute; no anon policy uses them.
revoke all on function app.files_writable(uuid, uuid), app.files_object_writable(text, text), app.files_insertable(uuid, uuid) from public, anon;
grant execute on function app.files_writable(uuid, uuid), app.files_object_writable(text, text), app.files_insertable(uuid, uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Row Level Security (brief: org members read org files; owner reads own; file.upload inserts;
-- platform admin all). Rows are never readable anonymously or across tenants, whatever the visibility:
-- public *bytes* are served by the public bucket, and anyone holding a file id can locate them through
-- files_public_ref, which returns public fields only (ADR-0121).
-- Supabase's default privileges grant anon every privilege on new public tables; anon reads no row of
-- files, so it keeps none (an error rather than an empty result, in every environment).
-- No delete policy: rows are soft-deleted through update; the purge worker (service role) hard-deletes.
-- -----------------------------------------------------------------------------
alter table public.files enable row level security;
revoke all on table public.files from anon;

create policy files_select_members on public.files for select to authenticated
  using (
    owner_user_id = auth.uid()
    or (organization_id is not null and app.is_member(organization_id))
    or app.is_platform_admin()
  );
create policy files_insert_uploaders on public.files for insert to authenticated
  with check (app.files_insertable(organization_id, owner_user_id) or app.is_platform_admin());
create policy files_update_uploaders on public.files for update to authenticated
  using (app.files_writable(organization_id, owner_user_id) or app.is_platform_admin())
  with check (app.files_writable(organization_id, owner_user_id) or app.is_platform_admin());

-- -----------------------------------------------------------------------------
-- files_public_ref: the public read path. For a public, ready, live file it returns where its bytes
-- are (bucket, path) plus what an <img> needs (content type, dimensions), and null for every other id.
-- Nothing about the tenant, the uploader, the checksum or the size, and no way to list: a caller learns
-- about a file only if it already holds its id. Storefronts call it with the anon key.
-- -----------------------------------------------------------------------------
create or replace function public.files_public_ref(p_file_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', f.id,
    'bucket', f.bucket,
    'path', f.path,
    'content_type', f.content_type,
    'width', f.width,
    'height', f.height
  )
  from public.files f
  where f.id = p_file_id and f.visibility = 'public' and f.status = 'ready' and f.deleted_at is null
$$;
revoke all on function public.files_public_ref(uuid) from public;
grant execute on function public.files_public_ref(uuid) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Storage buckets and object policies, installed only where Supabase Storage exists. A function rather
-- than an inline block so that pgTAP can run these very statements against stand-in storage tables
-- (the ephemeral test database has no storage schema). Re-runnable; only the migration owner may call it.
--   public-media: public bucket. Its bytes are served by the public URL endpoints, which do not consult
--     RLS, so there is deliberately no select policy: one would let anyone list the bucket and harvest
--     organization and user ids from the paths.
--   private-docs: no select policy either; bytes are reachable only through signed URLs minted
--     server-side with the service role after the use case checked the caller.
--   Writes in either bucket only while a pending intent row names the object and the caller may write
--     that row. Signed uploads are checked against this policy when the URL is signed with a user's JWT.
-- -----------------------------------------------------------------------------
create or replace function app.files_install_storage() returns boolean
language plpgsql set search_path = public as $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'files: storage schema absent, skipping buckets and object policies (ephemeral test database)';
    return false;
  end if;
  execute $q$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('public-media', 'public-media', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
      ('private-docs', 'private-docs', false, 52428800,
        array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/pdf', 'text/csv',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
    on conflict (id) do nothing $q$;
  execute $q$ drop policy if exists files_public_media_read on storage.objects $q$;
  execute $q$ drop policy if exists files_objects_insert_intents on storage.objects $q$;
  execute $q$ create policy files_objects_insert_intents on storage.objects for insert to authenticated
    with check (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name)) $q$;
  execute $q$ drop policy if exists files_objects_update_intents on storage.objects $q$;
  execute $q$ create policy files_objects_update_intents on storage.objects for update to authenticated
    using (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name))
    with check (bucket_id in ('public-media', 'private-docs') and app.files_object_writable(bucket_id, name)) $q$;
  return true;
end $$;
revoke all on function app.files_install_storage() from public, anon, authenticated, service_role;
select app.files_install_storage();

-- -----------------------------------------------------------------------------
-- files_finalize: pending -> ready plus FileUploaded in one transaction.
-- Called with the user's JWT (RPC) or by a worker as the service role (auth.uid() is null then).
-- Where Supabase Storage exists the stored object is the authority on size and type, so a direct RPC
-- caller can neither finalize bytes that never arrived nor under-report what it uploaded.
-- The organization quota (app.files_quota_limit) is checked against that size here, with one finalize
-- per organization at a time: FinalizeUpload checks it first with the application's StorageQuotaPolicy,
-- but only this check holds for direct RPC callers and for two uploads that each fit alone.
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
  v_size bigint := p_size;
  v_object jsonb;
  v_stored_type text;
  v_max bigint;
  v_limit bigint;
  v_used bigint;
begin
  if v_actor is null and coalesce(auth.role(), '') = 'anon' then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if p_size is null or p_size <= 0 then
    raise exception 'VALIDATION_FAILED: size must be a positive integer';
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
  if to_regclass('storage.objects') is not null then
    execute 'select metadata from storage.objects where bucket_id = $1 and name = $2'
      into v_object using v_file.bucket, v_file.path;
    if v_object is null then
      raise exception 'FILE_OBJECT_MISSING: no object at %/%', v_file.bucket, v_file.path;
    end if;
    v_size := coalesce((v_object ->> 'size')::bigint, p_size);
    v_stored_type := lower(btrim(split_part(v_object ->> 'mimetype', ';', 1)));
    if v_stored_type is not null and v_stored_type <> lower(v_file.content_type) then
      raise exception 'FILE_CONTENT_TYPE_MISMATCH: stored % for declared %', v_stored_type, v_file.content_type;
    end if;
    if v_size <= 0 then
      raise exception 'VALIDATION_FAILED: size must be a positive integer';
    end if;
  end if;
  v_max := app.files_max_bytes(v_file.content_type);
  if v_size > v_max then
    raise exception 'FILE_TOO_LARGE: % bytes exceeds % for %', v_size, v_max, v_file.content_type;
  end if;
  -- User files (avatars, claim uploads) count towards no organization quota.
  if v_file.owner_user_id is null and v_file.organization_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('files_quota:' || v_file.organization_id::text, 0));
    v_limit := app.files_quota_limit(v_file.organization_id);
    -- Every other live file of the organization; this intent's own reservation is replaced by v_size.
    select coalesce(sum(f.size_bytes), 0) into v_used
    from public.files f
    where f.organization_id = v_file.organization_id and f.owner_user_id is null and f.deleted_at is null
      and f.status in ('pending', 'ready') and f.id <> v_file.id;
    if v_limit is not null and v_used + v_size > v_limit then
      raise exception 'FILE_QUOTA_EXCEEDED: % bytes used, % incoming, limit %', v_used, v_size, v_limit;
    end if;
  end if;
  update public.files
  set status = 'ready',
      size_bytes = v_size,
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
revoke all on function public.files_finalize(uuid, bigint, integer, integer, text) from public, anon;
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
revoke all on function public.files_quota_used(uuid) from public, anon;
grant execute on function public.files_quota_used(uuid) to authenticated, service_role;
