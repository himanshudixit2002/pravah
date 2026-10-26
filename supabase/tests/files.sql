-- pgTAP: files module. Tenant isolation for public.files (no anonymous or cross-tenant row reads, whatever
-- the visibility), owners, members without file.upload, customers, platform admins, the public lookup,
-- the write guard (identity, state machine, content facts only through files_finalize), files_finalize
-- transitions, event and organization quota, constraints, files_quota_used, and the storage
-- bucket/object policies run against stand-in storage tables.
begin;
select plan(167);

-- schema
select has_table('public', 'files', 'files table exists');
select has_column('public', 'files', 'file_name', 'files.file_name exists');
select has_function('public', 'files_finalize', array['uuid', 'bigint', 'integer', 'integer', 'text'], 'files_finalize exists');
select has_function('public', 'files_quota_used', array['uuid'], 'files_quota_used exists');
select has_function('public', 'files_public_ref', array['uuid'], 'files_public_ref exists');
select has_function('app', 'files_writable', array['uuid', 'uuid'], 'files_writable helper exists');
select has_function('app', 'files_insertable', array['uuid', 'uuid'], 'files_insertable helper exists');
select has_function('app', 'files_object_writable', array['text', 'text'], 'files_object_writable helper exists');
select has_function('app', 'files_max_bytes', array['text'], 'files_max_bytes helper exists');
select has_function('app', 'files_quota_limit', array['uuid'], 'files_quota_limit helper exists');
select has_function('app', 'files_install_storage', 'storage installer exists');
select has_trigger('public', 'files', 'files_before_write', 'write guard trigger exists');
select is(app.files_max_bytes('image/png'), 10485760::bigint, 'png capped at 10 MB');
select is(app.files_max_bytes('application/pdf'), 26214400::bigint, 'pdf capped at 25 MB');
select is(app.files_max_bytes('text/csv'), 52428800::bigint, 'csv capped at 50 MB');
select is(app.files_max_bytes('application/zip'), null::bigint, 'unknown content types have no cap');
select is(app.files_quota_limit(gen_random_uuid()), 2147483648::bigint, 'every organization gets the 2 GB default quota (DEFAULT_STORAGE_QUOTA_BYTES)');
select ok(not app.files_install_storage(), 'storage installer is a no-op without a storage schema');

-- who may read rows at all: no anonymous or public-row policy, no privilege for anon whatever the defaults
select policies_are('public', 'files', array['files_select_members', 'files_insert_uploaders', 'files_update_uploaders'],
  'files has member, owner and platform-admin policies only: no public-row policy and no delete policy');
select policy_roles_are('public', 'files', 'files_select_members', array['authenticated'], 'only signed-in users have a read policy on files');
select table_privs_are('public', 'files', 'anon', array[]::text[], 'anon holds no privilege on files (public bytes do not make rows public)');

-- fixtures (superuser)
select tests.two_tenants('files') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('files-customer@example.com') as customer \gset
-- a suspended organization: user files may not be addressed to it
select tests.create_user('files-owner-c@example.com') as owner_c \gset
select tests.create_org(:'owner_c'::uuid, 'files-c') as org_c \gset
update public.organizations set status = 'suspended' where id = :'org_c'::uuid;
-- a member of A whose system role (viewer) lacks file.upload
select tests.create_user('files-viewer@example.com') as viewer \gset
select tests.add_member(:'org_a'::uuid, :'viewer'::uuid, 'viewer') as viewer_membership \gset
-- a platform admin, member of nothing
select tests.create_user('files-admin@example.com') as admin \gset
insert into public.platform_admins (user_id) values (:'admin'::uuid);

insert into public.files (organization_id, bucket, path, content_type, file_name, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_a'::uuid, 'public-media', :'org_a' || '/logo/a1.png', 'image/png', 'logo.png', 1000, 'public', 'logo', 'pending', 'organization', :'org_a')
returning id as file_a1 \gset
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_a'::uuid, 'private-docs', :'org_a' || '/invoice_pdf/a2.pdf', 'application/pdf', 2500, 'private', 'invoice_pdf', 'ready', 'invoice', 'inv-1')
returning id as file_a2 \gset
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_a'::uuid, 'public-media', :'org_a' || '/product_image/a3.png', 'image/png', 100, 'public', 'product_image', 'pending', 'organization', :'org_a')
returning id as file_a3 \gset
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_b'::uuid, 'public-media', :'org_b' || '/product_image/b1.png', 'image/png', 7000, 'public', 'product_image', 'pending', 'organization', :'org_b')
returning id as file_b1 \gset
insert into public.files (owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'customer'::uuid, 'public-media', 'users/' || :'customer' || '/avatar/u1.jpg', 'image/jpeg', 300, 'public', 'avatar', 'ready', 'user', :'customer')
returning id as file_u1 \gset
insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_a'::uuid, :'customer'::uuid, 'private-docs', 'users/' || :'customer' || '/claim_upload/c1.pdf', 'application/pdf', 400, 'private', 'claim_upload', 'pending', 'user', :'customer')
returning id as file_c1 \gset
-- a public logo that was soft-deleted: its bytes may linger until the purge, its location is not handed out
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, deleted_at, owner_type, owner_id)
values (:'org_a'::uuid, 'public-media', :'org_a' || '/logo/d1.png', 'image/png', 10, 'public', 'logo', 'deleted', now(), 'organization', :'org_a')
returning id as file_d1 \gset

select is((select count(*) from public.files), 7::bigint, 'seven fixture files as superuser');

-- ---------------------------------------------------------------------------
-- Owner A: sees A (including the customer claim addressed to A), never B, never other users' files
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.files where organization_id = :'org_a'::uuid and deleted_at is null), 4::bigint, 'owner A sees the four live files of A');
select is((select count(*) from public.files where organization_id = :'org_b'::uuid), 0::bigint, 'owner A sees no file of B');
select is((select count(*) from public.files where id = :'file_u1'::uuid), 0::bigint, 'owner A does not see another user''s avatar row, public bytes or not');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'public-media', %L, 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_b', :'org_b' || '/logo/hack.png', :'org_b'),
  '42501', null, 'owner A cannot insert a file into B');
select throws_ok(
  format($i$ insert into public.files (owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'public-media', %L, 'image/png', 1, 'public', 'avatar', 'user', %L) $i$, :'customer', 'users/' || :'customer' || '/avatar/hack.png', :'customer'),
  '42501', null, 'owner A cannot insert a user file for someone else');
select lives_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'private-docs', %L, 'text/csv', 50, 'private', 'import', 'organization', %L) $i$, :'org_a', :'org_a' || '/import/a4.csv', :'org_a'),
  'owner A can insert an organization file (file.upload via owner wildcard)');
select id as file_a4 from public.files where path = :'org_a' || '/import/a4.csv' \gset
select is((select created_by from public.files where id = :'file_a4'::uuid), :'owner_a'::uuid, 'created_by is the caller');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
    values (%L, 'private-docs', %L, 'text/csv', 50, 'private', 'import', 'ready', 'organization', %L) $i$, :'org_a', :'org_a' || '/import/ready.csv', :'org_a'),
  '23514', null, 'a client cannot insert a ready file: only files_finalize confirms an upload');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id, checksum)
    values (%L, 'private-docs', %L, 'text/csv', 50, 'private', 'import', 'organization', %L, 'forged') $i$, :'org_a', :'org_a' || '/import/sum.csv', :'org_a'),
  '23514', null, 'a client cannot record a checksum for bytes nobody verified');
select throws_ok(format($i$ update public.files set status = 'ready' where id = %L $i$, :'file_a3'),
  '23514', 'INVALID_STATE_TRANSITION: pending -> ready (only files_finalize confirms an upload)',
  'a client cannot mark its own pending file ready with a direct update');
update public.files set owner_type = 'hacked' where id = :'file_b1'::uuid;
select is((select count(*) from public.files where owner_type = 'hacked'), 0::bigint, 'cross-tenant update is a no-op for A');
delete from public.files where id = :'file_a1'::uuid;
select is((select count(*) from public.files where id = :'file_a1'::uuid), 1::bigint, 'there is no delete policy: rows are soft-deleted, the purge worker hard-deletes');
select ok(app.files_object_writable('public-media', :'org_a' || '/logo/a1.png'), 'storage object of a pending intent is writable by A');
select ok(not app.files_object_writable('public-media', :'org_b' || '/product_image/b1.png'), 'storage object of B is not writable by A');
select ok(not app.files_object_writable('private-docs', :'org_a' || '/invoice_pdf/a2.pdf'), 'storage object of a ready file is not writable');
select is(public.files_quota_used(:'org_a'::uuid), 3650::bigint, 'quota sums live pending+ready organization files, not user-owned claims');
select throws_ok(format('select public.files_quota_used(%L)', :'org_b'), 'P0001', 'FORBIDDEN: not a member of organization ' || :'org_b', 'owner A cannot read quota of B');
select throws_ok(format('select app.files_quota_limit(%L)', :'org_a'), '42501', null, 'clients cannot call the quota limit helper');

-- finalize as owner A
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_b1'), 'P0001', 'FORBIDDEN: file.upload required', 'owner A cannot finalize a file of B');
select throws_like(format('select public.files_finalize(%L, 1)', gen_random_uuid()), 'NOT_FOUND:%', 'finalizing an unknown file reports NOT_FOUND');
select throws_ok(format('select public.files_finalize(%L, -1)', :'file_a1'), 'P0001', 'VALIDATION_FAILED: size must be a positive integer', 'negative size is rejected');
select throws_ok(format('select public.files_finalize(%L, 0)', :'file_a1'), 'P0001', 'VALIDATION_FAILED: size must be a positive integer', 'an empty object is not an upload');
select throws_ok(format('select public.files_finalize(%L, 1, 0, 10)', :'file_a1'), 'P0001', 'VALIDATION_FAILED: dimensions must be positive', 'zero width is rejected');
select throws_like(format('select public.files_finalize(%L, %s)', :'file_a3', 10485761), 'FILE_TOO_LARGE:%', 'a stored object over the cap is rejected');
select is((select public.files_finalize(:'file_a1'::uuid, 999, 100, 50, 'sum-1') ->> 'status'), 'ready', 'files_finalize returns the ready row');
select is((select status from public.files where id = :'file_a1'::uuid), 'ready', 'row is ready after finalize');
select is((select size_bytes from public.files where id = :'file_a1'::uuid), 999::bigint, 'the reported size replaces the declared size');
select is((select width || 'x' || height from public.files where id = :'file_a1'::uuid), '100x50', 'dimensions recorded');
select is((select checksum from public.files where id = :'file_a1'::uuid), 'sum-1', 'checksum recorded');
select is((select version from public.files where id = :'file_a1'::uuid), 2, 'version bumped by the trigger');
select is((select updated_by from public.files where id = :'file_a1'::uuid), :'owner_a'::uuid, 'updated_by is the actor');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a1'), 'P0001', 'INVALID_STATE_TRANSITION: ready -> ready', 'finalizing twice is an invalid transition');
select throws_ok(format($i$ update public.files set size_bytes = 1 where id = %L $i$, :'file_a1'),
  '23514', 'VALIDATION_FAILED: only files_finalize records an upload''s size, dimensions and checksum',
  'a client cannot shrink the recorded size of a ready file to slip under the quota');
select ok(not app.files_object_writable('public-media', :'org_a' || '/logo/a1.png'), 'storage object is no longer writable once ready');
select is(public.files_quota_used(:'org_a'::uuid), 3649::bigint, 'quota follows the finalized size');
select tests.clear_auth();

select is((select count(*) from public.outbox_events where name = 'FileUploaded'), 1::bigint, 'one FileUploaded event appended');
select is(
  (select payload from public.outbox_events where name = 'FileUploaded'),
  jsonb_build_object('organizationId', :'org_a', 'fileId', :'file_a1', 'ownerType', 'organization', 'ownerId', :'org_a',
                     'contentType', 'image/png', 'sizeBytes', 999, 'visibility', 'public'),
  'FileUploaded payload matches the catalog schema');
select is((select actor_id from public.outbox_events where name = 'FileUploaded'), :'owner_a'::uuid, 'event actor is owner A');
select is((select organization_id from public.outbox_events where name = 'FileUploaded'), :'org_a'::uuid, 'event is scoped to organization A');

-- ---------------------------------------------------------------------------
-- Owner B: nothing of A, not even public ready rows; their location only through the public lookup
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.files where organization_id = :'org_a'::uuid), 0::bigint, 'owner B sees no row of A at all');
select is((select count(*) from public.files where id = :'file_a1'::uuid), 0::bigint, 'owner B does not see the public ready logo of A (bytes are public, the row is not)');
select is((select count(*) from public.files where id = :'file_a3'::uuid), 0::bigint, 'owner B does not see a pending public file of A');
select is((select count(*) from public.files where id = :'file_c1'::uuid), 0::bigint, 'owner B does not see a claim addressed to A');
select is(public.files_public_ref(:'file_a1'::uuid) ->> 'path', :'org_a' || '/logo/a1.png', 'owner B can locate the public ready logo of A through the lookup');
update public.files set status = 'deleted', deleted_at = now() where id = :'file_a2'::uuid;
select throws_ok(format('select public.files_quota_used(%L)', :'org_a'), 'P0001', null, 'owner B cannot read quota of A');
select is(public.files_quota_used(:'org_b'::uuid), 7000::bigint, 'owner B reads own quota');
select tests.clear_auth();
select is((select status from public.files where id = :'file_a2'::uuid), 'ready', 'owner B could not soft-delete a file of A');

-- ---------------------------------------------------------------------------
-- Viewer of A (member, no file.upload): reads A's rows, writes nothing
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'viewer'::uuid);
select is((select count(*) from public.files where organization_id = :'org_a'::uuid and deleted_at is null), 5::bigint, 'a viewer sees the live files of A, the claim addressed to A included');
select is((select count(*) from public.files where organization_id = :'org_b'::uuid), 0::bigint, 'a viewer of A sees nothing of B');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'public-media', %L, 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a' || '/logo/viewer.png', :'org_a'),
  '42501', null, 'a viewer cannot insert: file.upload is required');
update public.files set owner_type = 'viewer_edit' where id = :'file_a3'::uuid;
select throws_ok(format('select public.files_finalize(%L, 100)', :'file_a3'), 'P0001', 'FORBIDDEN: file.upload required', 'a viewer cannot finalize');
select ok(not app.files_object_writable('public-media', :'org_a' || '/product_image/a3.png'), 'a viewer may not write the bytes of a pending intent');
select is(public.files_quota_used(:'org_a'::uuid), 3649::bigint, 'a viewer may read the quota of its organization');
select tests.clear_auth();
select is((select owner_type from public.files where id = :'file_a3'::uuid), 'organization', 'the viewer''s update was a no-op');

-- ---------------------------------------------------------------------------
-- Customer (no membership): own files only, may write them, may address claims to active businesses only
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'customer'::uuid);
select is((select count(*) from public.files where owner_user_id = :'customer'::uuid), 2::bigint, 'customer sees both own files');
select is((select count(*) from public.files where id = :'file_a2'::uuid), 0::bigint, 'customer cannot see a private file of A');
select is((select count(*) from public.files where id = :'file_a1'::uuid), 0::bigint, 'customer does not see the public ready logo of A');
update public.files set owner_type = 'claim', owner_id = 'claim-1' where id = :'file_c1'::uuid;
select is((select owner_type || ':' || owner_id from public.files where id = :'file_c1'::uuid), 'claim:claim-1', 'customer attached own claim upload');
update public.files set owner_type = 'hacked' where id = :'file_a3'::uuid;
select is((select count(*) from public.files where owner_type = 'hacked'), 0::bigint, 'customer cannot update an organization file');
select throws_ok(
  format($i$ update public.files set owner_user_id = %L where id = %L $i$, :'owner_a', :'file_c1'),
  '23514', null, 'customer cannot hand own file to another user');
select throws_ok(
  format($i$ update public.files set organization_id = %L where id = %L $i$, :'org_c', :'file_c1'),
  '23514', null, 'customer cannot re-address a claim after insert (to a suspended business here)');
select lives_ok(
  format($i$ insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, %L, 'private-docs', %L, 'image/png', 1, 'private', 'claim_upload', 'user', %L) $i$, :'org_a', :'customer', 'users/' || :'customer' || '/claim_upload/c2.png', :'customer'),
  'customer can address a claim upload to an active organization');
select lives_ok(
  format($i$ insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, %L, 'private-docs', %L, 'image/png', 1, 'private', 'claim_upload', 'user', %L) $i$, :'org_b', :'customer', 'users/' || :'customer' || '/claim_upload/c5.png', :'customer'),
  'customer can address a claim upload to another active organization (B)');
select throws_ok(
  format($i$ insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, %L, 'private-docs', %L, 'image/png', 1, 'private', 'claim_upload', 'user', %L) $i$, :'org_c', :'customer', 'users/' || :'customer' || '/claim_upload/c3.png', :'customer'),
  '42501', null, 'customer cannot address a claim upload to a suspended organization');
select throws_ok(
  format($i$ insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, %L, 'private-docs', %L, 'image/png', 1, 'private', 'claim_upload', 'user', %L) $i$, gen_random_uuid(), :'customer', 'users/' || :'customer' || '/claim_upload/c4.png', :'customer'),
  '42501', null, 'customer cannot address a claim upload to an organization that does not exist');
select is((select public.files_finalize(:'file_c1'::uuid, 400) ->> 'status'), 'ready', 'customer finalizes own claim upload');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a3'), 'P0001', 'FORBIDDEN: file.upload required', 'customer cannot finalize an organization file');
select throws_ok(format('select public.files_quota_used(%L)', :'org_a'), 'P0001', null, 'customer cannot read quota of A');
select tests.clear_auth();
select is((select owner_user_id || '@' || organization_id from public.files where id = :'file_c1'::uuid), :'customer' || '@' || :'org_a', 'claim upload still belongs to the customer and addresses A');

-- the claim addressed to B is B's to see, not A's
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.files where path = 'users/' || :'customer' || '/claim_upload/c5.png'), 1::bigint, 'owner B sees the claim addressed to B');
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.files where path = 'users/' || :'customer' || '/claim_upload/c5.png'), 0::bigint, 'owner A does not see the claim addressed to B');
select tests.clear_auth();

-- ---------------------------------------------------------------------------
-- Platform admin: reads and writes every tenant's rows, finalizes for anyone, reads any quota
-- ---------------------------------------------------------------------------
select count(*) as total_files from public.files \gset
select tests.authenticate_as(:'admin'::uuid);
select is((select count(*) from public.files), :'total_files'::bigint, 'a platform admin sees every row');
select lives_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'private-docs', %L, 'application/pdf', 10, 'private', 'verification_doc', 'organization', %L) $i$, :'org_b', :'org_b' || '/verification_doc/b2.pdf', :'org_b'),
  'a platform admin can insert a file for any organization');
update public.files set owner_type = 'product', owner_id = 'p-b' where id = :'file_b1'::uuid;
select is((select owner_type || ':' || owner_id from public.files where id = :'file_b1'::uuid), 'product:p-b', 'a platform admin can update any organization''s file');
select ok(app.files_object_writable('public-media', :'org_b' || '/product_image/b1.png'), 'a platform admin may write the bytes of any pending intent');
select is((select public.files_finalize(:'file_b1'::uuid, 6000) ->> 'status'), 'ready', 'a platform admin can finalize any organization''s file');
select is((select updated_by from public.files where id = :'file_b1'::uuid), :'admin'::uuid, 'the admin is recorded as the last writer');
select is(public.files_quota_used(:'org_b'::uuid), 6010::bigint, 'a platform admin can read any organization''s quota');
select tests.clear_auth();

-- ---------------------------------------------------------------------------
-- Anonymous: no table privilege at all, no writes, no functions except the public lookup
-- ---------------------------------------------------------------------------
select tests.authenticate_as_anon();
select throws_ok('select count(*) from public.files', '42501', null, 'anon cannot select files (public bytes do not make rows public)');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'public-media', %L, 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a' || '/logo/anon.png', :'org_a'),
  '42501', null, 'anon cannot insert');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a3'), '42501', null, 'anon cannot execute files_finalize');
select throws_ok(format('select public.files_quota_used(%L)', :'org_a'), '42501', null, 'anon cannot execute files_quota_used');
select throws_ok(format('select app.files_object_writable(%L, %L)', 'public-media', :'org_a' || '/logo/a1.png'), '42501', null, 'anon cannot execute the write predicates');
select is(
  array(select jsonb_object_keys(public.files_public_ref(:'file_u1'::uuid)) order by 1),
  array['bucket', 'content_type', 'height', 'id', 'path', 'width'],
  'the public lookup returns public fields only: no organization, owner, uploader, checksum or size');
select is(public.files_public_ref(:'file_u1'::uuid) ->> 'path', 'users/' || :'customer' || '/avatar/u1.jpg', 'anon locates a public ready avatar by id');
select is(public.files_public_ref(:'file_a1'::uuid) ->> 'bucket', 'public-media', 'anon locates a public ready logo by id');
select is(public.files_public_ref(:'file_a2'::uuid), null::jsonb, 'the lookup never describes a private file');
select is(public.files_public_ref(:'file_a3'::uuid), null::jsonb, 'the lookup never describes a pending file');
select is(public.files_public_ref(:'file_d1'::uuid), null::jsonb, 'the lookup never describes a deleted file');
select is(public.files_public_ref(gen_random_uuid()), null::jsonb, 'the lookup answers null for unknown ids');
select tests.clear_auth();

-- ---------------------------------------------------------------------------
-- Service context (no JWT): finalize without an actor, event without actor
-- ---------------------------------------------------------------------------
select is((select public.files_finalize(:'file_a3'::uuid, 100) ->> 'status'), 'ready', 'service context finalizes without an actor');
select is((select actor_id from public.outbox_events where name = 'FileUploaded' and payload ->> 'fileId' = :'file_a3'), null::uuid, 'service-side event carries no actor');
select is(public.files_public_ref(:'file_a3'::uuid) ->> 'id', :'file_a3', 'a public file becomes locatable once ready');

-- ---------------------------------------------------------------------------
-- Write guard: identity, location and type are fixed at insert; the writer comes from the JWT; status
-- follows the state machine for every writer; clients attach and soft-delete but never confirm uploads
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok(format($i$ update public.files set organization_id = %L where id = %L $i$, :'org_b', :'file_a4'), '23514', null, 'a writer cannot move a file to another organization');
select throws_ok(format($i$ update public.files set path = %L where id = %L $i$, :'org_a' || '/import/moved.csv', :'file_a4'), '23514', null, 'a writer cannot repoint a file at another object');
select throws_ok(format($i$ update public.files set visibility = 'public', bucket = 'public-media' where id = %L $i$, :'file_a2'), '23514', null, 'a writer cannot make a private file public');
select throws_ok(format($i$ update public.files set purpose = 'export', content_type = 'application/pdf' where id = %L $i$, :'file_a4'), '23514', null, 'a writer cannot change purpose or type');
update public.files set owner_type = 'import_batch', updated_by = :'owner_b'::uuid where id = :'file_a4'::uuid;
select is((select owner_type || ':' || updated_by from public.files where id = :'file_a4'::uuid), 'import_batch:' || :'owner_a', 'updated_by is the caller, whatever the client sends');
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id, created_by, updated_by)
values (:'org_a'::uuid, 'private-docs', :'org_a' || '/import/a5.csv', 'text/csv', 1, 'private', 'import', 'organization', :'org_a', :'owner_b'::uuid, :'owner_b'::uuid);
select is((select created_by || '|' || updated_by from public.files where path = :'org_a' || '/import/a5.csv'), :'owner_a' || '|' || :'owner_a', 'created_by and updated_by are the caller on insert');
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
values (:'org_a'::uuid, 'private-docs', :'org_a' || '/import/a6.csv', 'text/csv', 1, 'private', 'import', 'organization', :'org_a')
returning id as file_a6 \gset
select lives_ok(format($i$ update public.files set status = 'deleted', deleted_at = now() where id = %L $i$, :'file_a6'), 'a writer soft-deletes a file with a direct update');
select throws_ok(format($i$ update public.files set status = 'pending', deleted_at = null where id = %L $i$, :'file_a6'), '23514', null, 'a writer cannot bring a deleted file back');
select tests.clear_auth();
select is((select status || ':' || updated_by from public.files where id = :'file_a6'::uuid), 'deleted:' || :'owner_a', 'the soft delete is recorded with its author');
-- the service role is trusted with content facts, never with identity or the state machine
set local role service_role;
select throws_ok(format($i$ update public.files set owner_user_id = %L where id = %L $i$, :'owner_a', :'file_u1'), '23514', null, 'not even the service role re-addresses a file');
select throws_ok(format($i$ update public.files set organization_id = %L where id = %L $i$, :'org_b', :'file_c1'), '23514', null, 'not even the service role moves a claim to another business');
select throws_ok(format($i$ update public.files set status = 'ready', deleted_at = null where id = %L $i$, :'file_d1'), '23514', 'INVALID_STATE_TRANSITION: deleted -> ready', 'a deleted file stays deleted, even for the service role');
reset role;

-- ---------------------------------------------------------------------------
-- Constraints (superuser)
-- ---------------------------------------------------------------------------
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'private-docs', 'x/mismatch.png', 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'bucket must match visibility');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'private-docs', 'x/bad.zip', 'application/zip', 1, 'private', 'other', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'unsupported content types are rejected');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', 'x/big.png', 'image/png', 10485761, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'size above the cap is rejected');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', 'x/avatar.png', 'image/png', 1, 'public', 'avatar', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'user purposes need owner_user_id');
select throws_ok(format($i$ insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, %L, 'public-media', 'x/logo-user.png', 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'customer', :'org_a'),
  '23514', null, 'organization purposes cannot be user-owned');
select throws_ok($i$ insert into public.files (bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values ('public-media', 'x/orphan.png', 'image/png', 1, 'public', 'logo', 'organization', 'x') $i$,
  '23514', null, 'a file needs an organization or a user');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', 'x/owner.png', 'image/png', 1, 'public', 'logo', 'Bad Type', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'owner_type must be lower snake case');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', '../escape.png', 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'paths cannot traverse');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
  values (%L, 'public-media', 'x/deleted.png', 'image/png', 1, 'public', 'logo', 'deleted', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'deleted status needs deleted_at');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', %L, 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a' || '/logo/a1.png', :'org_a'),
  '23505', null, 'paths are unique');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, file_name, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', 'x/ctrl.png', 'image/png', E'bad\nname.png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'file_name rejects control characters');
select throws_ok(format($i$ insert into public.files (organization_id, bucket, path, content_type, file_name, size_bytes, visibility, purpose, owner_type, owner_id)
  values (%L, 'public-media', 'x/long.png', 'image/png', repeat('a', 256), 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a'),
  '23514', null, 'file_name is capped at 255 characters');
select is((select file_name from public.files where id = :'file_a1'::uuid), 'logo.png', 'file_name is stored for display');

-- quota excludes soft-deleted rows: a1 999 + a2 2500 + a3 100 + a4 50 + a5 1 (a6 was withdrawn), then a2 leaves
select is(public.files_quota_used(:'org_a'::uuid), 3650::bigint, 'quota before the soft delete');
update public.files set status = 'deleted', deleted_at = now() where id = :'file_a2'::uuid;
select is(public.files_quota_used(:'org_a'::uuid), 1150::bigint, 'soft-deleted files leave the quota');

-- ---------------------------------------------------------------------------
-- Organization quota at finalize (2 GB): organization D holds forty 50 MB spreadsheets and two 1-byte
-- reservations, leaving 50331647 bytes (48 MB minus one byte) for the next upload.
-- ---------------------------------------------------------------------------
select tests.create_user('files-owner-d@example.com') as owner_d \gset
select tests.create_org(:'owner_d'::uuid, 'files-d') as org_d \gset
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
select :'org_d'::uuid, 'private-docs', :'org_d' || '/import/bulk-' || n || '.csv', 'text/csv', 52428800, 'private', 'import', 'ready', 'organization', :'org_d'
from generate_series(1, 40) as n;
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
values (:'org_d'::uuid, 'private-docs', :'org_d' || '/import/q1.csv', 'text/csv', 1, 'private', 'import', 'organization', :'org_d')
returning id as file_q1 \gset
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
values (:'org_d'::uuid, 'private-docs', :'org_d' || '/import/q2.csv', 'text/csv', 1, 'private', 'import', 'organization', :'org_d')
returning id as file_q2 \gset
insert into public.files (organization_id, owner_user_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
values (:'org_d'::uuid, :'customer'::uuid, 'private-docs', 'users/' || :'customer' || '/claim_upload/cd.pdf', 'application/pdf', 1, 'private', 'claim_upload', 'user', :'customer')
returning id as file_cd \gset

select tests.authenticate_as(:'owner_d'::uuid);
select is(public.files_quota_used(:'org_d'::uuid), 2097152002::bigint, 'organization D: forty 50 MB files and two 1-byte reservations');
select throws_like(format('select public.files_finalize(%L, %s)', :'file_q1', 50331648), 'FILE_QUOTA_EXCEEDED:%', 'files_finalize refuses bytes that push the organization past its quota, counting the other reservations');
select is((select status || ':' || size_bytes from public.files where id = :'file_q1'::uuid), 'pending:1', 'the refused intent stays pending with its reservation, for the stale-intent sweep');
select is((select public.files_finalize(:'file_q1'::uuid, 50331647) ->> 'status'), 'ready', 'an upload that fills the quota exactly is accepted');
select throws_like(format('select public.files_finalize(%L, 2)', :'file_q2'), 'FILE_QUOTA_EXCEEDED:%', 'a full organization cannot finalize more than an intent reserved');
select is((select public.files_finalize(:'file_q2'::uuid, 1) ->> 'status'), 'ready', 'the reservation itself still fits');
select is(public.files_quota_used(:'org_d'::uuid), 2147483648::bigint, 'organization D is exactly at its quota');
select tests.authenticate_as(:'customer'::uuid);
select is((select public.files_finalize(:'file_cd'::uuid, 26214400) ->> 'status'), 'ready', 'user files count towards no organization quota, even a full one');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'FileUploaded' and payload ->> 'fileId' = :'file_q1'), 1::bigint, 'the refused attempt appended no event, the accepted one did');

-- ---------------------------------------------------------------------------
-- With Supabase Storage present. Stand-in tables carry the columns these statements use; the policies
-- and the finalize branch below are the migration's own, run through app.files_install_storage().
-- ---------------------------------------------------------------------------
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets (id),
  name text not null,
  owner uuid,
  metadata jsonb,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;

select ok(app.files_install_storage(), 'the installer runs where storage exists');
select ok(app.files_install_storage(), 'the installer can run again');
select is(
  (select array_agg(id || ':' || public || ':' || file_size_limit order by id) from storage.buckets),
  array['private-docs:false:52428800', 'public-media:true:10485760'],
  'two buckets: private-docs (private, 50 MB) and public-media (public, 10 MB)');
select is((select allowed_mime_types from storage.buckets where id = 'public-media'), array['image/jpeg', 'image/png', 'image/webp', 'image/avif'], 'public-media takes images only');
select policies_are('storage', 'objects', array['files_objects_insert_intents', 'files_objects_update_intents'],
  'storage.objects has intent-guarded write policies and no read policy (no listing, private bytes only through signed URLs)');

-- pending intents of A (as owner A) plus one of B (superuser)
select tests.authenticate_as(:'owner_a'::uuid);
insert into public.files (id, organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id) values
  ('00000000-0000-4000-8000-0000000005a1', :'org_a'::uuid, 'public-media', :'org_a' || '/logo/s1.png', 'image/png', 10, 'public', 'logo', 'organization', :'org_a'),
  ('00000000-0000-4000-8000-0000000005a3', :'org_a'::uuid, 'public-media', :'org_a' || '/logo/s3.png', 'image/png', 10, 'public', 'logo', 'organization', :'org_a'),
  ('00000000-0000-4000-8000-0000000005a4', :'org_a'::uuid, 'private-docs', :'org_a' || '/invoice_pdf/s4.pdf', 'application/pdf', 10, 'private', 'invoice_pdf', 'organization', :'org_a'),
  ('00000000-0000-4000-8000-0000000005a5', :'org_a'::uuid, 'public-media', :'org_a' || '/logo/s5.png', 'image/png', 10, 'public', 'logo', 'organization', :'org_a');
select tests.clear_auth();
insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
values (:'org_b'::uuid, 'public-media', :'org_b' || '/logo/s6.png', 'image/png', 10, 'public', 'logo', 'organization', :'org_b');

select tests.authenticate_as(:'owner_a'::uuid);
select lives_ok(
  format($i$ insert into storage.objects (bucket_id, name, metadata) values ('public-media', %L, '{"size": 5000, "mimetype": "image/png"}') $i$, :'org_a' || '/logo/s1.png'),
  'owner A may write the bytes of its pending intent');
select throws_ok(
  format($i$ insert into storage.objects (bucket_id, name, metadata) values ('public-media', %L, '{"size": 1}') $i$, :'org_b' || '/logo/s6.png'),
  '42501', null, 'owner A may not write the bytes of B''s intent');
select throws_ok(
  format($i$ insert into storage.objects (bucket_id, name, metadata) values ('public-media', %L, '{"size": 1}') $i$, :'org_a' || '/logo/no-intent.png'),
  '42501', null, 'no bytes without an intent row');
select throws_ok(
  format($i$ insert into storage.objects (bucket_id, name, metadata) values ('private-docs', %L, '{"size": 1}') $i$, :'org_a' || '/invoice_pdf/a2.pdf'),
  '42501', null, 'no bytes for a file that is no longer pending');
insert into storage.objects (bucket_id, name, metadata)
values ('public-media', :'org_a' || '/logo/s3.png', '{"size": 10, "mimetype": "application/pdf"}'),
       ('public-media', :'org_a' || '/logo/s5.png', '{"size": 10485761, "mimetype": "image/png"}');
select is((select count(*) from storage.objects), 0::bigint, 'even the uploader cannot list objects: there is no read policy');
select is((select public.files_finalize('00000000-0000-4000-8000-0000000005a1', 10) ->> 'size_bytes')::bigint, 5000::bigint, 'files_finalize records the size storage holds, not the size the caller reports');
select throws_like('select public.files_finalize(''00000000-0000-4000-8000-0000000005a4'', 10)', 'FILE_OBJECT_MISSING:%', 'files_finalize refuses an intent whose bytes never arrived');
select throws_like('select public.files_finalize(''00000000-0000-4000-8000-0000000005a3'', 10)', 'FILE_CONTENT_TYPE_MISMATCH:%', 'files_finalize refuses bytes of another type than declared');
select throws_like('select public.files_finalize(''00000000-0000-4000-8000-0000000005a5'', 10)', 'FILE_TOO_LARGE:%', 'files_finalize applies the cap to the stored size');
select is(public.files_quota_used(:'org_a'::uuid), 6180::bigint, 'the quota counts the stored size of the finalized intent');
select tests.clear_auth();

select tests.authenticate_as_anon();
select is((select count(*) from storage.objects where bucket_id = 'public-media'), 0::bigint, 'anon cannot list public-media: ids in paths stay unlisted (public URLs do not consult RLS)');
select tests.clear_auth();

select * from finish();
rollback;
