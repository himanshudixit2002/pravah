-- Test helpers available in local and CI databases (loaded by `supabase db reset` via config.toml and by
-- scripts/db-test.sh). Never deployed to staging or production.
create extension if not exists pgtap;
create schema if not exists tests;

-- Creates an auth user and returns its id.
create or replace function tests.create_user(p_email text, p_phone text default null) returns uuid
language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, phone) values (v_id, p_email, p_phone);
  return v_id;
end $$;

-- Switches the session to `authenticated` with the given user id (RLS applies from here on).
create or replace function tests.authenticate_as(p_user uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aud', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  execute 'set local role authenticated';
end $$;

-- Switches to the anonymous role.
create or replace function tests.authenticate_as_anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  execute 'set local role anon';
end $$;

-- Back to the superuser / service context.
create or replace function tests.clear_auth() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  execute 'reset role';
end $$;

-- Creates an organization owned by p_user with the default branch, bypassing auth (runs as superuser).
create or replace function tests.create_org(p_user uuid, p_slug text, p_plan text default 'growth') returns uuid
language plpgsql as $$
declare v_org uuid;
begin
  perform tests.authenticate_as(p_user);
  v_org := public.create_organization(initcap(replace(p_slug, '-', ' ')), p_slug, p_plan, 'retail', array['retail'], null, 'Asia/Kolkata', '27');
  perform tests.clear_auth();
  update public.organizations set status = 'active' where id = v_org;
  return v_org;
end $$;

-- Adds a user to an organization with a system role key.
create or replace function tests.add_member(p_org uuid, p_user uuid, p_role_key text, p_branch_ids uuid[] default null) returns uuid
language plpgsql as $$
declare v_role uuid; v_id uuid;
begin
  select id into v_role from public.roles where organization_id is null and key = p_role_key;
  insert into public.organization_members (organization_id, user_id, role_id, branch_ids, status)
  values (p_org, p_user, v_role, p_branch_ids, 'active') returning id into v_id;
  return v_id;
end $$;

-- Returns the default branch of an organization.
create or replace function tests.default_branch(p_org uuid) returns uuid
language sql as $$ select id from public.branches where organization_id = p_org and is_default limit 1 $$;

-- Standard two-tenant fixture: returns (owner_a, org_a, owner_b, org_b) as a jsonb object.
create or replace function tests.two_tenants(p_prefix text default 'tenant') returns jsonb
language plpgsql as $$
declare a uuid; b uuid; oa uuid; ob uuid;
begin
  a := tests.create_user(p_prefix || '-owner-a@example.com');
  b := tests.create_user(p_prefix || '-owner-b@example.com');
  oa := tests.create_org(a, p_prefix || '-a');
  ob := tests.create_org(b, p_prefix || '-b');
  return jsonb_build_object('ownerA', a, 'orgA', oa, 'ownerB', b, 'orgB', ob);
end $$;

grant usage on schema tests to anon, authenticated, service_role;
grant execute on all functions in schema tests to anon, authenticated, service_role;
