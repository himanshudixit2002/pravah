-- pgTAP: files module. Tenant isolation for public.files, public/anon visibility, owner access,
-- files_finalize transitions and event, constraints, files_quota_used.
begin;
select plan(78);

-- schema
select has_table('public', 'files', 'files table exists');
select has_function('public', 'files_finalize', array['uuid', 'bigint', 'integer', 'integer', 'text'], 'files_finalize exists');
select has_function('public', 'files_quota_used', array['uuid'], 'files_quota_used exists');
select has_function('app', 'files_writable', array['uuid', 'uuid'], 'files_writable helper exists');
select has_function('app', 'files_object_writable', array['text', 'text'], 'files_object_writable helper exists');
select has_function('app', 'files_max_bytes', array['text'], 'files_max_bytes helper exists');
select is(app.files_max_bytes('image/png'), 10485760::bigint, 'png capped at 10 MB');
select is(app.files_max_bytes('application/pdf'), 26214400::bigint, 'pdf capped at 25 MB');
select is(app.files_max_bytes('text/csv'), 52428800::bigint, 'csv capped at 50 MB');
select is(app.files_max_bytes('application/zip'), null::bigint, 'unknown content types have no cap');

-- fixtures (superuser)
select tests.two_tenants('files') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('files-customer@example.com') as customer \gset

insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, status, owner_type, owner_id)
values (:'org_a'::uuid, 'public-media', :'org_a' || '/logo/a1.png', 'image/png', 1000, 'public', 'logo', 'pending', 'organization', :'org_a')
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

select is((select count(*) from public.files), 6::bigint, 'six fixture files as superuser');

-- ---------------------------------------------------------------------------
-- Owner A: sees A (including the customer claim addressed to A), never B
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.files where organization_id = :'org_a'::uuid), 4::bigint, 'owner A sees the four files of A');
select is((select count(*) from public.files where organization_id = :'org_b'::uuid), 0::bigint, 'owner A sees no file of B');
select is((select count(*) from public.files where id = :'file_u1'::uuid), 1::bigint, 'owner A sees a public ready avatar (public bytes anyway)');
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
select is((select created_by from public.files where path = :'org_a' || '/import/a4.csv'), :'owner_a'::uuid, 'created_by is filled by the trigger');
update public.files set owner_type = 'hacked' where id = :'file_b1'::uuid;
select is((select count(*) from public.files where owner_type = 'hacked'), 0::bigint, 'cross-tenant update is a no-op for A');
select ok(app.files_object_writable('public-media', :'org_a' || '/logo/a1.png'), 'storage object of a pending intent is writable by A');
select ok(not app.files_object_writable('public-media', :'org_b' || '/product_image/b1.png'), 'storage object of B is not writable by A');
select ok(not app.files_object_writable('private-docs', :'org_a' || '/invoice_pdf/a2.pdf'), 'storage object of a ready file is not writable');
select is(public.files_quota_used(:'org_a'::uuid), 3650::bigint, 'quota sums pending+ready organization files, not user-owned claims');
select throws_ok(format('select public.files_quota_used(%L)', :'org_b'), 'P0001', 'FORBIDDEN: not a member of organization ' || :'org_b', 'owner A cannot read quota of B');

-- finalize as owner A
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_b1'), 'P0001', 'FORBIDDEN: file.upload required', 'owner A cannot finalize a file of B');
select throws_like(format('select public.files_finalize(%L, 1)', gen_random_uuid()), 'NOT_FOUND:%', 'finalizing an unknown file reports NOT_FOUND');
select throws_ok(format('select public.files_finalize(%L, -1)', :'file_a1'), 'P0001', 'VALIDATION_FAILED: size must be a non-negative integer', 'negative size is rejected');
select throws_ok(format('select public.files_finalize(%L, 1, 0, 10)', :'file_a1'), 'P0001', 'VALIDATION_FAILED: dimensions must be positive', 'zero width is rejected');
select throws_like(format('select public.files_finalize(%L, %s)', :'file_a3', 10485761), 'FILE_TOO_LARGE:%', 'a stored object over the cap is rejected');
select is((select public.files_finalize(:'file_a1'::uuid, 999, 100, 50, 'sum-1') ->> 'status'), 'ready', 'files_finalize returns the ready row');
select is((select status from public.files where id = :'file_a1'::uuid), 'ready', 'row is ready after finalize');
select is((select size_bytes from public.files where id = :'file_a1'::uuid), 999::bigint, 'storage-reported size replaces the declared size');
select is((select width || 'x' || height from public.files where id = :'file_a1'::uuid), '100x50', 'dimensions recorded');
select is((select checksum from public.files where id = :'file_a1'::uuid), 'sum-1', 'checksum recorded');
select is((select version from public.files where id = :'file_a1'::uuid), 2, 'version bumped by the trigger');
select is((select updated_by from public.files where id = :'file_a1'::uuid), :'owner_a'::uuid, 'updated_by is the actor');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a1'), 'P0001', 'INVALID_STATE_TRANSITION: ready -> ready', 'finalizing twice is an invalid transition');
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
-- Owner B: nothing of A except public ready rows
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select is((select count(*) from public.files where organization_id = :'org_a'::uuid and visibility = 'private'), 0::bigint, 'owner B sees no private file of A');
select is((select count(*) from public.files where id = :'file_a1'::uuid), 1::bigint, 'owner B sees the public ready logo of A');
select is((select count(*) from public.files where id = :'file_a3'::uuid), 0::bigint, 'owner B does not see a pending public file of A');
select is((select count(*) from public.files where id = :'file_c1'::uuid), 0::bigint, 'owner B does not see a claim addressed to A');
update public.files set status = 'deleted', deleted_at = now() where id = :'file_a2'::uuid;
select throws_ok(format('select public.files_quota_used(%L)', :'org_a'), 'P0001', null, 'owner B cannot read quota of A');
select is(public.files_quota_used(:'org_b'::uuid), 7000::bigint, 'owner B reads own quota');
select tests.clear_auth();
select is((select status from public.files where id = :'file_a2'::uuid), 'ready', 'owner B could not soft-delete a file of A');

-- ---------------------------------------------------------------------------
-- Customer (no membership): own files only, may write them
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'customer'::uuid);
select is((select count(*) from public.files where owner_user_id = :'customer'::uuid), 2::bigint, 'customer sees both own files');
select is((select count(*) from public.files where id = :'file_a2'::uuid), 0::bigint, 'customer cannot see a private file of A');
select is((select count(*) from public.files where id = :'file_a1'::uuid), 1::bigint, 'customer sees the public ready logo of A');
update public.files set owner_type = 'claim', owner_id = 'claim-1' where id = :'file_c1'::uuid;
select is((select owner_type || ':' || owner_id from public.files where id = :'file_c1'::uuid), 'claim:claim-1', 'customer attached own claim upload');
update public.files set owner_type = 'hacked' where id = :'file_a3'::uuid;
select is((select count(*) from public.files where owner_type = 'hacked'), 0::bigint, 'customer cannot update an organization file');
select throws_ok(
  format($i$ update public.files set owner_user_id = %L where id = %L $i$, :'owner_a', :'file_c1'),
  '42501', null, 'customer cannot hand own file to another user');
select is((select public.files_finalize(:'file_c1'::uuid, 400) ->> 'status'), 'ready', 'customer finalizes own claim upload');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a3'), 'P0001', 'FORBIDDEN: file.upload required', 'customer cannot finalize an organization file');
select throws_ok(format('select public.files_quota_used(%L)', :'org_a'), 'P0001', null, 'customer cannot read quota of A');
select tests.clear_auth();
select is((select owner_user_id from public.files where id = :'file_c1'::uuid), :'customer'::uuid, 'claim upload still belongs to the customer');

-- ---------------------------------------------------------------------------
-- Anonymous: public ready rows only, no writes, no functions
-- ---------------------------------------------------------------------------
select tests.authenticate_as_anon();
select is((select count(*) from public.files where id = :'file_u1'::uuid), 1::bigint, 'anon sees a public ready avatar row');
select is((select count(*) from public.files where visibility = 'private'), 0::bigint, 'anon sees no private row');
select is((select count(*) from public.files where status = 'pending'), 0::bigint, 'anon sees no pending row');
select throws_ok(
  format($i$ insert into public.files (organization_id, bucket, path, content_type, size_bytes, visibility, purpose, owner_type, owner_id)
    values (%L, 'public-media', %L, 'image/png', 1, 'public', 'logo', 'organization', %L) $i$, :'org_a', :'org_a' || '/logo/anon.png', :'org_a'),
  '42501', null, 'anon cannot insert');
select throws_ok(format('select public.files_finalize(%L, 1)', :'file_a3'), '42501', null, 'anon cannot execute files_finalize');
select tests.clear_auth();

-- ---------------------------------------------------------------------------
-- Service context (no JWT): finalize without an actor, event without actor
-- ---------------------------------------------------------------------------
select is((select public.files_finalize(:'file_a3'::uuid, 100) ->> 'status'), 'ready', 'service context finalizes without an actor');
select is((select actor_id from public.outbox_events where name = 'FileUploaded' and payload ->> 'fileId' = :'file_a3'), null::uuid, 'service-side event carries no actor');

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

-- quota excludes soft-deleted rows
update public.files set status = 'deleted', deleted_at = now() where id = :'file_a2'::uuid;
select is(public.files_quota_used(:'org_a'::uuid), 1149::bigint, 'soft-deleted files leave the quota');

select * from finish();
rollback;
