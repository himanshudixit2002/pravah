-- pgTAP: tenancy foundation. Member of A never reads/writes B; helpers behave; numbering is gapless.
-- Pattern for every module test: build fixtures as superuser, capture ids with \gset, switch roles with tests.authenticate_as.
begin;
select plan(28);

select has_table('public', 'organizations', 'organizations table exists');
select has_table('public', 'organization_members', 'members table exists');
select has_function('app', 'is_member', 'is_member helper exists');
select has_function('app', 'next_document_number', 'document numbering exists');

-- fixtures (ids captured into psql variables so they survive role switches)
select tests.two_tenants('found') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a \gset

select is((select count(*) from public.organizations), 2::bigint, 'two organizations created as superuser');
select is((select count(*) from public.branches), 2::bigint, 'each organization has a default branch');
select is((select count(*) from public.outbox_events where name = 'OrganizationCreated'), 2::bigint, 'OrganizationCreated events in outbox');

-- Owner A sees only A
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.organizations), 1::bigint, 'owner A sees exactly one organization');
select is((select id from public.organizations), :'org_a'::uuid, 'and it is organization A');
select is((select count(*) from public.branches where organization_id = :'org_b'::uuid), 0::bigint, 'owner A cannot see B branches');
select is((select count(*) from public.organization_members where organization_id = :'org_b'::uuid), 0::bigint, 'owner A cannot see B members');
select ok(app.is_member(:'org_a'::uuid), 'is_member true for own org');
select ok(not app.is_member(:'org_b'::uuid), 'is_member false for other org');
select ok(app.has_permission(:'org_a'::uuid, 'invoice.issue'), 'owner has wildcard permission');
select ok(not app.has_permission(:'org_b'::uuid, 'invoice.issue'), 'no permission on other org');

-- Owner A cannot update B (0 rows affected, no error)
update public.organizations set display_name = 'hacked' where id = :'org_b'::uuid;
select tests.clear_auth();
select isnt((select display_name from public.organizations where id = :'org_b'::uuid), 'hacked', 'cross-tenant update is a no-op');

-- Cashier role scoped to a branch
select tests.create_user('found-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier', array[:'branch_a'::uuid]);
select tests.authenticate_as(:'cashier'::uuid);
select ok(app.has_permission(:'org_a'::uuid, 'pos.use'), 'cashier can use pos');
select ok(not app.has_permission(:'org_a'::uuid, 'ledger.post'), 'cashier cannot post ledger');
select ok(app.has_branch_access(:'org_a'::uuid, :'branch_a'::uuid), 'cashier has access to assigned branch');
select ok(not app.has_branch_access(:'org_a'::uuid, gen_random_uuid()), 'cashier lacks access to other branch');
select tests.clear_auth();

-- Gapless numbering
select is(app.next_document_number(:'org_a'::uuid, 'invoice', '2026-27', 'INV', 4), 'INV/2026-27/0001', 'first number');
select is(app.next_document_number(:'org_a'::uuid, 'invoice', '2026-27', 'INV', 4), 'INV/2026-27/0002', 'second number');

-- Grants. Supabase's default privileges hand anon, authenticated and service_role EXECUTE on every new
-- function and every privilege on every new table, so the foundation revokes each by name and grants
-- back exactly its callers (the app.* helpers keep theirs: policies and definer functions use them).
select is(
  (select array_agg(r.role || ' ' || f.fn order by f.fn, r.role)
   from (values
     ('public.create_organization(text, text, text, text, text[], text, text, char)', false, true, false),
     ('public.accept_invite(text)', false, true, false)
   ) as f(fn, anon_may, authenticated_may, service_may)
   cross join lateral (values ('anon', f.anon_may), ('authenticated', f.authenticated_may), ('service_role', f.service_may)) as r(role, expected)
   where has_function_privilege(r.role, f.fn, 'execute') <> r.expected),
  null::text[], 'execute grants match the matrix for the foundation functions');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.organizations', array['select', 'update']),
                ('public.branches', array['select', 'insert', 'update', 'delete']),
                ('public.permissions', array['select']),
                ('public.roles', array['select', 'insert', 'update', 'delete']),
                ('public.organization_members', array['select', 'insert', 'update', 'delete']),
                ('public.organization_invites', array['select', 'insert', 'update', 'delete']),
                ('public.platform_admins', array['select']),
                ('public.outbox_events', array[]::text[]),
                ('public.processed_events', array[]::text[]),
                ('public.idempotency_keys', array[]::text[]),
                ('public.document_sequences', array[]::text[])) as t(tbl, member_privs)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv = any (t.member_privs))),
  null::text[], 'anon holds no table privilege; members hold exactly the operations their policies allow');
select tests.authenticate_as_anon();
select throws_ok($$select public.create_organization('Visitor Shop', 'visitor-shop')$$, '42501', null, 'anonymous callers cannot create an organization');
select throws_ok($$select count(*) from public.organizations$$, '42501', null, 'anonymous callers cannot read organizations');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_ok($$select count(*) from public.outbox_events$$, '42501', null, 'members cannot read the outbox (service role only)');
select throws_ok(format($$delete from public.organizations where id = %L$$, :'org_a'), '42501', null, 'members cannot delete an organization');
select tests.clear_auth();

select * from finish();
rollback;
