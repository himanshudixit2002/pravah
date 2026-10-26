-- pgTAP: organizations module. Tenant isolation for every new table, SQL function happy paths,
-- permission failures, last-owner rule (RPC and direct-write paths), custom role validation,
-- settings version conflicts, server-held onboarding gate, worker-side setters.
begin;
select plan(157);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select has_table('public', 'organization_settings', 'organization_settings exists');
select has_table('public', 'organization_onboarding_steps', 'organization_onboarding_steps exists');
select has_table('public', 'organization_closure_requests', 'organization_closure_requests exists');
select has_table('public', 'verification_requests', 'verification_requests exists');
select has_column('public', 'organizations', 'closure_requested_at', 'organizations.closure_requested_at exists');
select has_function('public', 'org_update_settings', 'org_update_settings exists');
select has_function('public', 'org_invite_member', 'org_invite_member exists');
select has_function('public', 'org_change_member_role', 'org_change_member_role exists');
select has_function('public', 'org_remove_member', 'org_remove_member exists');
select has_function('public', 'org_create_custom_role', 'org_create_custom_role exists');
select has_function('public', 'org_request_verification', 'org_request_verification exists');
select has_function('public', 'org_set_verified', 'org_set_verified exists');
select has_function('public', 'org_set_plan_code', 'org_set_plan_code exists');
select has_trigger('public', 'organization_members', 'organization_members_guard', 'organization_members has the direct-write guard');
select has_trigger('public', 'roles', 'roles_guard', 'roles has the direct-write guard');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, settings/onboarding/closure/verification rows for both
-- -----------------------------------------------------------------------------
select tests.two_tenants('orgs') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.default_branch(:'org_a'::uuid) as branch_a \gset

select $j${"document_series":{"invoice":{"prefix":"INV","padding":4,"resetYearly":true}},"fiscal":{"startMonth":4},"tax":{"gstin":null,"pan":null,"stateCode":"27","compositionScheme":false,"roundingMode":"invoice"},"locale":{"currency":"INR","locale":"en-IN","timezone":"Asia/Kolkata","dateFormat":"dd/MM/yyyy"},"payment_terms":{"defaultDueDays":30,"lateFeeBasisPoints":null,"notes":null},"delivery":{"mode":"enquiry","serviceAreas":[],"deliveryFeeMinor":0,"minimumOrderMinor":0,"currency":"INR"},"templates":{"invoiceTemplateKey":"classic","showLogo":true,"footerNote":null,"termsAndConditions":null,"signatureFileId":null},"notification_prefs":{"channels":{"email":true,"sms":false,"push":true,"whatsapp":false},"digest":"daily","lowStockAlerts":true,"dailySummary":true,"newOrderAlerts":true}}$j$::text as defaults \gset

insert into public.organization_settings (organization_id, document_series, fiscal, tax, locale, payment_terms, delivery, templates, notification_prefs)
select o, d -> 'document_series', d -> 'fiscal', d -> 'tax', d -> 'locale', d -> 'payment_terms', d -> 'delivery', d -> 'templates', d -> 'notification_prefs'
from (values (:'org_a'::uuid), (:'org_b'::uuid)) as t(o), (select :'defaults'::jsonb as d) as s;
insert into public.organization_onboarding_steps (organization_id, step_key) values (:'org_a'::uuid, 'profile'), (:'org_b'::uuid, 'profile');
insert into public.organization_closure_requests (organization_id, requested_by, scheduled_for, status)
values (:'org_b'::uuid, :'owner_b'::uuid, now() + interval '30 days', 'cancelled');
insert into public.verification_requests (organization_id, document_file_ids, status, decided_by, decided_at)
values (:'org_b'::uuid, array[gen_random_uuid()], 'rejected', :'owner_b'::uuid, now());
select id as closure_b from public.organization_closure_requests where organization_id = :'org_b'::uuid \gset
select id as verification_b from public.verification_requests where organization_id = :'org_b'::uuid \gset

-- -----------------------------------------------------------------------------
-- Tenant isolation: owner A never reads or writes B's rows in any new table
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.organization_settings where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B settings');
select is((select count(*) from public.organization_settings where organization_id = :'org_a'::uuid), 1::bigint, 'A reads own settings');
select is((select count(*) from public.organization_onboarding_steps where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B onboarding steps');
select is((select count(*) from public.organization_closure_requests where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B closure requests');
select is((select count(*) from public.verification_requests where organization_id = :'org_b'::uuid), 0::bigint, 'A cannot read B verification requests');

select throws_ok(
  format($$insert into public.organization_settings (organization_id, document_series, fiscal, tax, locale, payment_terms, delivery, templates, notification_prefs) values (%L, '{}', '{}', '{}', '{}', '{}', '{}', '{}', '{}')$$, :'org_b'),
  '42501', null, 'A cannot insert settings for B');
select throws_ok(
  format($$insert into public.organization_onboarding_steps (organization_id, step_key) values (%L, 'address')$$, :'org_b'),
  '42501', null, 'A cannot insert onboarding steps for B');
select throws_ok(
  format($$insert into public.organization_closure_requests (organization_id, requested_by, scheduled_for) values (%L, %L, now())$$, :'org_b', :'owner_a'),
  '42501', null, 'A cannot insert closure requests for B');
select throws_ok(
  format($$insert into public.verification_requests (organization_id, document_file_ids) values (%L, array[gen_random_uuid()])$$, :'org_b'),
  '42501', null, 'A cannot insert verification requests for B');

update public.organization_settings set fiscal = '{"startMonth":1}' where organization_id = :'org_b'::uuid;
update public.organization_onboarding_steps set completed_at = now() where organization_id = :'org_b'::uuid;
update public.organization_closure_requests set status = 'pending' where organization_id = :'org_b'::uuid;
update public.verification_requests set status = 'approved' where organization_id = :'org_b'::uuid;
select tests.clear_auth();
select is((select fiscal ->> 'startMonth' from public.organization_settings where organization_id = :'org_b'::uuid), '4', 'cross-tenant settings update is a no-op');
select is((select completed_at from public.organization_onboarding_steps where organization_id = :'org_b'::uuid), null, 'cross-tenant onboarding update is a no-op');
select is((select status from public.organization_closure_requests where id = :'closure_b'::uuid), 'cancelled', 'cross-tenant closure update is a no-op');
select is((select status from public.verification_requests where id = :'verification_b'::uuid), 'rejected', 'cross-tenant verification update is a no-op');

-- Members cannot decide their own verification or closure requests (platform admin only)
select tests.authenticate_as(:'owner_b'::uuid);
update public.verification_requests set status = 'approved' where id = :'verification_b'::uuid;
select tests.clear_auth();
select is((select status from public.verification_requests where id = :'verification_b'::uuid), 'rejected', 'members cannot change verification decisions');

-- Protected columns on organizations
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like(format($$update public.organizations set verified_at = now() where id = %L$$, :'org_a'), 'FORBIDDEN%', 'members cannot self-verify');
select throws_like(format($$update public.organizations set plan_code = 'enterprise' where id = %L$$, :'org_a'), 'FORBIDDEN%', 'members cannot change their plan');
update public.organizations set display_name = 'Orgs A Renamed' where id = :'org_a'::uuid;
select is((select display_name from public.organizations where id = :'org_a'::uuid), 'Orgs A Renamed', 'managers still edit the profile');

-- -----------------------------------------------------------------------------
-- Settings: optimistic concurrency, write-through, permissions
-- -----------------------------------------------------------------------------
select is((public.org_update_settings(:'org_a'::uuid, 'fiscal', '{"startMonth":1}', 1, null) ->> 'version')::int, 2, 'settings update bumps the version');
select is((select fiscal_year_start_month from public.organizations where id = :'org_a'::uuid), 1, 'fiscal start month is written through');
select throws_like(format($$select public.org_update_settings(%L, 'fiscal', '{"startMonth":4}', 1, null)$$, :'org_a'), 'CONFLICT%', 'stale version is a CONFLICT');
select throws_like(format($$select public.org_update_settings(%L, 'bogus', '{}', 2, null)$$, :'org_a'), 'ORG_SETTINGS_SECTION_UNKNOWN%', 'unknown section is refused');
select throws_like(format($$select public.org_update_settings(%L, 'tax', '[]', 2, null)$$, :'org_a'), 'VALIDATION_FAILED%', 'non-object section value is refused');
select is((public.org_update_settings(:'org_a'::uuid, 'tax', '{"gstin":"27AAPFU0939F1ZV","pan":"AAPFU0939F","stateCode":"27","compositionScheme":false,"roundingMode":"line"}', 2, null) ->> 'version')::int, 3, 'tax section updates');
select is((select gstin from public.organizations where id = :'org_a'::uuid), '27AAPFU0939F1ZV', 'GSTIN is written through');
select throws_like(format($$select public.org_update_settings(%L, 'fiscal', '{"startMonth":4}', 3, null)$$, :'org_b'), 'FORBIDDEN%', 'A cannot update B settings through the function');
select tests.clear_auth();

select tests.create_user('orgs-viewer@example.com') as viewer_a \gset
select tests.add_member(:'org_a'::uuid, :'viewer_a'::uuid, 'viewer');
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.org_update_settings(%L, 'fiscal', '{"startMonth":4}', 3, null)$$, :'org_a'), 'FORBIDDEN%', 'viewer cannot update settings');
select throws_like(format($$select public.org_create_branch(null, %L, 'Nope', 'NOPE', '{}', null, null, null, null, '{}', null)$$, :'org_a'), 'FORBIDDEN%', 'viewer cannot create branches');
select throws_like(format($$select public.org_request_verification(null, %L, array[gen_random_uuid()], null)$$, :'org_a'), 'FORBIDDEN%', 'viewer cannot request verification');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Creation wrapper, onboarding activation, public profile, slug availability
-- -----------------------------------------------------------------------------
select tests.create_user('orgs-founder@example.com') as founder \gset
select tests.authenticate_as(:'founder'::uuid);
select public.org_create_organization('Fresh Shop', 'fresh-shop', 'starter', 'retail', array['food'], null, 'Asia/Kolkata', '27', :'defaults'::jsonb, array['business_type', 'profile', 'address', 'branding']) as created \gset
select (:'created'::jsonb -> 'organization' ->> 'id') as org_c \gset
select is(:'created'::jsonb -> 'organization' ->> 'status', 'onboarding', 'new organization starts onboarding');
select is((:'created'::jsonb -> 'branch' ->> 'is_default')::boolean, true, 'creation returns the default branch');
select is((select count(*) from public.organization_settings where organization_id = :'org_c'::uuid), 1::bigint, 'creation seeds settings');
select is((select count(*) from public.organization_onboarding_steps where organization_id = :'org_c'::uuid), 4::bigint, 'creation seeds the checklist');
select throws_like($$select public.org_create_organization('Dup', 'fresh-shop', 'starter', 'retail', '{}', null, 'Asia/Kolkata', null, '{}'::jsonb, '{}')$$, 'ORG_SLUG_TAKEN%', 'duplicate slug is refused');
select throws_like($$select public.org_create_organization('Bad', 'Bad Slug', 'starter', 'retail', '{}', null, 'Asia/Kolkata', null, '{}'::jsonb, '{}')$$, 'ORG_SLUG_INVALID%', 'invalid slug is refused');
select throws_like(format($$select public.org_create_organization('Odd', 'odd-steps', 'starter', 'retail', '{}', null, 'Asia/Kolkata', null, %L::jsonb, array['profile', 'ghost_step'])$$, :'defaults'), 'ORG_ONBOARDING_STEP_UNKNOWN%', 'creation refuses unknown checklist keys');
-- The required-step list lives in SQL: an optional step alone never activates, whatever the caller sends
select is((public.org_complete_onboarding_step(:'org_c'::uuid, 'branding', '{}') ->> 'activated')::boolean, false, 'optional step does not activate');
select is((select status from public.organizations where id = :'org_c'::uuid), 'onboarding', 'organization stays onboarding until the required steps are done');
select is((public.org_complete_onboarding_step(:'org_c'::uuid, 'business_type', '{}') ->> 'activated')::boolean, false, 'first required step does not activate');
select is((public.org_complete_onboarding_step(:'org_c'::uuid, 'profile', '{"x":1}') ->> 'activated')::boolean, false, 'second required step does not activate');
select is((public.org_complete_onboarding_step(:'org_c'::uuid, 'address', '{}') ->> 'activated')::boolean, true, 'last required step activates');
select is((select status from public.organizations where id = :'org_c'::uuid), 'active', 'organization is active after onboarding');
select isnt((select completed_at from public.organization_onboarding_steps where organization_id = :'org_c'::uuid and step_key = 'address'), null, 'completion time is stamped by the server');
select throws_like(format($$select public.org_complete_onboarding_step(%L, 'Bad Step', '{}')$$, :'org_c'), 'ORG_ONBOARDING_STEP_UNKNOWN%', 'malformed step key is refused');
select throws_like(format($$select public.org_complete_onboarding_step(%L, 'ghost_step', '{}')$$, :'org_c'), 'ORG_ONBOARDING_STEP_UNKNOWN%', 'well-formed unknown step key is refused');
select throws_like(format($$select public.org_complete_onboarding_step(%L, 'branding', '[]')$$, :'org_c'), 'VALIDATION_FAILED%', 'non-object step data is refused');
select tests.clear_auth();

select tests.authenticate_as_anon();
select is(public.org_slug_available('fresh-shop'), false, 'taken slug is unavailable');
select is(public.org_slug_available('still-free'), true, 'free slug is available');
select isnt(public.org_public_profile('fresh-shop'), null, 'public profile is readable anonymously');
select is(jsonb_array_length(public.org_public_profile('fresh-shop') -> 'branches'), 1, 'public profile lists active branches');
select is(public.org_public_profile('fresh-shop') ? 'gstin', false, 'public profile hides tax identifiers');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Branches
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select public.org_create_branch(null, :'org_a'::uuid, 'Andheri', 'and', '{"city":"Mumbai"}', 19.1, 72.8, null, null, '{}', null) as branch_row \gset
select is(:'branch_row'::jsonb ->> 'code', 'AND', 'branch code is upper-cased');
select throws_like(format($$select public.org_create_branch(null, %L, 'Dup', 'AND', '{}', null, null, null, null, '{}', null)$$, :'org_a'), 'ORG_BRANCH_CODE_TAKEN%', 'duplicate branch code is refused');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'BranchCreated' and organization_id = :'org_a'::uuid and payload ->> 'name' = 'Andheri'), 1::bigint, 'BranchCreated event appended');

-- -----------------------------------------------------------------------------
-- Team: invites, accept, role change, removal, last-owner rule
-- -----------------------------------------------------------------------------
select id as cashier_role from public.roles where organization_id is null and key = 'cashier' \gset
select id as owner_role from public.roles where organization_id is null and key = 'owner' \gset
select id as admin_role from public.roles where organization_id is null and key = 'admin' \gset
select id as owner_member_a from public.organization_members where organization_id = :'org_a'::uuid and user_id = :'owner_a'::uuid \gset

select tests.authenticate_as(:'owner_a'::uuid);
select public.org_invite_member(null, :'org_a'::uuid, 'orgs-hire@example.com', null, :'cashier_role'::uuid, array[:'branch_a'::uuid], now() + interval '7 days') as invite_row \gset
select is(:'invite_row'::jsonb ->> 'status', 'pending', 'invite is created pending');
select matches(:'invite_row'::jsonb ->> 'token', '^[0-9a-f]{48}$', 'invite token is generated server-side');
select throws_like(format($$select public.org_invite_member(null, %L, 'ORGS-HIRE@example.com', null, %L, null, null)$$, :'org_a', :'cashier_role'), 'ORG_INVITE_ALREADY_PENDING%', 'duplicate pending invite is refused');
select throws_like(format($$select public.org_invite_member(null, %L, 'x@example.com', null, %L, array[gen_random_uuid()], null)$$, :'org_a', :'cashier_role'), 'ORG_BRANCH_NOT_FOUND%', 'invite with foreign branch is refused');
select throws_like(format($$select public.org_invite_member(null, %L, null, null, %L, null, null)$$, :'org_a', :'cashier_role'), 'ORG_INVITE_CONTACT_REQUIRED%', 'invite needs email or phone');
select tests.clear_auth();
select payload ->> 'token' as invite_token from public.outbox_events where name = 'MemberInvited' and payload ->> 'inviteId' = :'invite_row'::jsonb ->> 'id' \gset
select is(:'invite_token', :'invite_row'::jsonb ->> 'token', 'MemberInvited event carries the token');

select tests.create_user('orgs-hire@example.com') as hire \gset
select tests.authenticate_as(:'hire'::uuid);
select is(public.accept_invite(:'invite_token'), :'org_a'::uuid, 'invitee accepts and joins A');
select tests.clear_auth();
select id as hire_member from public.organization_members where organization_id = :'org_a'::uuid and user_id = :'hire'::uuid \gset
select is((select role_id from public.organization_members where id = :'hire_member'::uuid), :'cashier_role'::uuid, 'joined member holds the invited role');

-- An admin (team.manage, no wildcard) cannot hand out the owner role
select tests.create_user('orgs-admin@example.com') as admin_a \gset
select tests.add_member(:'org_a'::uuid, :'admin_a'::uuid, 'admin') as admin_member \gset
select tests.authenticate_as(:'admin_a'::uuid);
select throws_like(format($$select public.org_invite_member(null, %L, 'co@example.com', null, %L, null, null)$$, :'org_a', :'owner_role'), 'FORBIDDEN%', 'admin cannot invite an owner');
select throws_like(format($$select public.org_change_member_role(%L, %L, %L)$$, :'org_a', :'hire_member', :'owner_role'), 'FORBIDDEN%', 'admin cannot promote to owner');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'sneaky', 'Sneaky', null, array['billing.manage'])$$, :'org_a'), 'FORBIDDEN%', 'admin cannot grant permissions they lack');
select tests.clear_auth();

select tests.authenticate_as(:'owner_a'::uuid);
select is((public.org_change_member_role(:'org_a'::uuid, :'hire_member'::uuid, :'admin_role'::uuid) ->> 'role_id')::uuid, :'admin_role'::uuid, 'owner changes a member role');
select throws_like(format($$select public.org_change_member_role(%L, %L, %L)$$, :'org_a', :'owner_member_a', :'admin_role'), 'ORG_LAST_OWNER_REQUIRED%', 'last owner cannot be demoted');
select throws_like(format($$select public.org_remove_member(%L, %L)$$, :'org_a', :'owner_member_a'), 'ORG_OWNER_CANNOT_BE_REMOVED%', 'owner of record cannot be removed');
select throws_like(format($$select public.org_change_member_role(%L, %L, %L)$$, :'org_a', :'hire_member', gen_random_uuid()), 'ORG_ROLE_NOT_FOUND%', 'unknown role is refused');
select lives_ok(format($$select public.org_remove_member(%L, %L)$$, :'org_a', :'hire_member'), 'owner removes a member');
select is((select count(*) from public.organization_members where id = :'hire_member'::uuid), 0::bigint, 'removed member row is gone');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'MemberRemoved' and organization_id = :'org_a'::uuid), 1::bigint, 'MemberRemoved event appended');

-- A second owner makes demotion possible; then that owner is the last one
select tests.create_user('orgs-coowner@example.com') as coowner \gset
select tests.add_member(:'org_a'::uuid, :'coowner'::uuid, 'owner') as coowner_member \gset
select tests.authenticate_as(:'owner_a'::uuid);
select is((public.org_change_member_role(:'org_a'::uuid, :'owner_member_a'::uuid, :'admin_role'::uuid) ->> 'role_id')::uuid, :'admin_role'::uuid, 'owner demotes self when another owner exists');
select throws_like(format($$select public.org_remove_member(%L, %L)$$, :'org_a', :'coowner_member'), 'ORG_LAST_OWNER_REQUIRED%', 'org_remove_member refuses the last owner');
select throws_like(format($$select public.org_change_member_role(%L, %L, %L)$$, :'org_a', :'owner_member_a', :'owner_role'), 'FORBIDDEN%', 'demoted owner cannot promote self back');
select tests.clear_auth();
select tests.authenticate_as(:'coowner'::uuid);
select is((public.org_change_member_role(:'org_a'::uuid, :'owner_member_a'::uuid, :'owner_role'::uuid) ->> 'role_id')::uuid, :'owner_role'::uuid, 'remaining owner promotes the founder back');
select tests.clear_auth();

-- Viewer has no team.manage
select tests.authenticate_as(:'viewer_a'::uuid);
select throws_like(format($$select public.org_remove_member(%L, %L)$$, :'org_a', :'coowner_member'), 'FORBIDDEN%', 'viewer cannot remove members');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Custom roles
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select public.org_create_custom_role(null, :'org_a'::uuid, 'floor_lead', 'Floor lead', null, array['pos.use', 'invoice.view', 'pos.use']) as role_row \gset
select (:'role_row'::jsonb ->> 'id') as custom_role \gset
select is((:'role_row'::jsonb -> 'permissions')::text, '["invoice.view", "pos.use"]', 'custom role permissions are deduplicated and sorted');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'ghost', 'Ghost', null, array['ghost.key'])$$, :'org_a'), 'ORG_UNKNOWN_PERMISSION%', 'unknown permission key fails');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'boss', 'Boss', null, array['*'])$$, :'org_a'), 'ORG_UNKNOWN_PERMISSION%', 'wildcard is not grantable');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'admin', 'Admin', null, array['pos.use'])$$, :'org_a'), 'ORG_ROLE_KEY_TAKEN%', 'system role key is taken');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'floor_lead', 'Again', null, array['pos.use'])$$, :'org_a'), 'ORG_ROLE_KEY_TAKEN%', 'duplicate custom key is taken');
select throws_like(format($$select public.org_create_custom_role(null, %L, 'Bad Key', 'Bad', null, array['pos.use'])$$, :'org_a'), 'VALIDATION_FAILED%', 'malformed key is refused');
select is((public.org_update_custom_role(:'org_a'::uuid, :'custom_role'::uuid, 'Shift lead', 'desc', array['pos.use'], 1) ->> 'version')::int, 2, 'custom role update bumps version');
select throws_like(format($$select public.org_update_custom_role(%L, %L, 'Stale', null, array['pos.use'], 1)$$, :'org_a', :'custom_role'), 'CONFLICT%', 'stale role version is a CONFLICT');
select throws_like(format($$select public.org_update_custom_role(%L, %L, 'Nope', null, null, 1)$$, :'org_a', :'cashier_role'), 'ORG_SYSTEM_ROLE_IMMUTABLE%', 'system roles cannot be edited');
select is((public.org_change_member_role(:'org_a'::uuid, :'coowner_member'::uuid, :'custom_role'::uuid) ->> 'role_id')::uuid, :'custom_role'::uuid, 'custom role can be assigned');
select throws_like(format($$select public.org_delete_custom_role(%L, %L)$$, :'org_a', :'custom_role'), 'ORG_ROLE_IN_USE%', 'role in use cannot be deleted');
select is((public.org_change_member_role(:'org_a'::uuid, :'coowner_member'::uuid, :'admin_role'::uuid) ->> 'role_id')::uuid, :'admin_role'::uuid, 'member reassigned');
select lives_ok(format($$select public.org_delete_custom_role(%L, %L)$$, :'org_a', :'custom_role'), 'unused custom role is deleted');
select throws_like(format($$select public.org_delete_custom_role(%L, %L)$$, :'org_a', :'cashier_role'), 'ORG_SYSTEM_ROLE_IMMUTABLE%', 'system roles cannot be deleted');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Verification requests
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select public.org_request_verification(null, :'org_a'::uuid, array[gen_random_uuid(), gen_random_uuid()], 'GST certificate') as verification_row \gset
select is(:'verification_row'::jsonb ->> 'status', 'pending', 'verification request is pending');
select throws_like(format($$select public.org_request_verification(null, %L, array[gen_random_uuid()], null)$$, :'org_a'), 'ORG_VERIFICATION_PENDING%', 'second request while pending is refused');
select throws_like(format($$select public.org_request_verification(null, %L, '{}'::uuid[], null)$$, :'org_b'), 'FORBIDDEN%', 'A cannot request verification for B');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'VerificationRequested' and organization_id = :'org_a'::uuid), 1::bigint, 'VerificationRequested event appended');
select tests.authenticate_as(:'owner_b'::uuid);
select throws_like(format($$select public.org_request_verification(null, %L, '{}'::uuid[], null)$$, :'org_b'), 'ORG_VERIFICATION_DOCUMENTS_REQUIRED%', 'documents are required');
select tests.clear_auth();

-- Platform admin reads every tenant's requests
select tests.create_user('orgs-platform-admin@example.com') as padmin \gset
insert into public.platform_admins (user_id) values (:'padmin'::uuid);
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.verification_requests), 2::bigint, 'platform admin sees requests of both tenants');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Worker-side setters behind the consumed events (OrganizationVerified / VerificationDecided ->
-- verified_at, SubscriptionChanged -> plan_code): service role only, idempotent
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_b'::uuid);
select throws_ok(format($$select public.org_set_verified(%L, now())$$, :'org_b'), '42501', null, 'members cannot call org_set_verified');
select throws_ok(format($$select public.org_set_plan_code(%L, 'enterprise')$$, :'org_b'), '42501', null, 'members cannot call org_set_plan_code');
select tests.clear_auth();
select is((public.org_set_verified(:'org_b'::uuid, '2026-05-01T00:00:00Z') ->> 'verified_at')::timestamptz, '2026-05-01T00:00:00Z'::timestamptz, 'service role stamps verified_at');
select is((public.org_set_verified(:'org_b'::uuid, '2026-06-01T00:00:00Z') ->> 'verified_at')::timestamptz, '2026-05-01T00:00:00Z'::timestamptz, 'a second stamp keeps the first verification time');
select is((select verified_at from public.organizations where id = :'org_b'::uuid), '2026-05-01T00:00:00Z'::timestamptz, 'verified_at is persisted');
select is(public.org_set_plan_code(:'org_b'::uuid, 'enterprise') ->> 'plan_code', 'enterprise', 'service role mirrors the plan code');
select is((select plan_code from public.organizations where id = :'org_b'::uuid), 'enterprise', 'plan_code is persisted');
select throws_like($$select public.org_set_plan_code(gen_random_uuid(), 'enterprise')$$, 'ORG_NOT_FOUND%', 'unknown organization is reported');
select throws_like(format($$select public.org_set_plan_code(%L, '')$$, :'org_b'), 'VALIDATION_FAILED%', 'empty plan code is refused');

-- -----------------------------------------------------------------------------
-- Direct table writes (the PostgREST path: foundation policies are `for all` on team.manage) re-apply
-- the owner-of-record, last-owner, owner-role-assignment and permission-catalog rules
-- -----------------------------------------------------------------------------
select tests.create_user('orgs-direct-owner@example.com') as d_owner \gset
select tests.create_org(:'d_owner'::uuid, 'orgs-direct') as org_d \gset
select tests.create_user('orgs-direct-admin@example.com') as d_admin \gset
select tests.add_member(:'org_d'::uuid, :'d_admin'::uuid, 'admin') as d_admin_member \gset
select tests.create_user('orgs-direct-cashier@example.com') as d_cashier \gset
select tests.add_member(:'org_d'::uuid, :'d_cashier'::uuid, 'cashier') as d_cashier_member \gset
select tests.create_user('orgs-direct-newcomer@example.com') as d_newcomer \gset
select id as d_owner_member from public.organization_members where organization_id = :'org_d'::uuid and user_id = :'d_owner'::uuid \gset
select tests.authenticate_as(:'d_owner'::uuid);
select public.org_create_custom_role(null, :'org_d'::uuid, 'shift_lead', 'Shift lead', null, array['pos.use']) ->> 'id' as d_role \gset
select tests.clear_auth();

select tests.authenticate_as(:'d_admin'::uuid);
select throws_like(format($$update public.organization_members set role_id = %L where id = %L$$, :'owner_role', :'d_admin_member'), 'FORBIDDEN%', 'direct update cannot hand out the owner role');
select is(app.has_permission(:'org_d'::uuid, '*'), false, 'admin still lacks the wildcard after the attempt');
select throws_like(format($$insert into public.organization_members (organization_id, user_id, role_id, status) values (%L, %L, %L, 'active')$$, :'org_d', :'d_newcomer', :'owner_role'), 'FORBIDDEN%', 'direct insert cannot seat a new owner');
select throws_like(format($$delete from public.organization_members where id = %L$$, :'d_owner_member'), 'ORG_OWNER_CANNOT_BE_REMOVED%', 'direct delete cannot remove the owner of record');
select throws_like(format($$update public.organization_members set status = 'suspended' where id = %L$$, :'d_owner_member'), 'ORG_OWNER_CANNOT_BE_REMOVED%', 'direct update cannot suspend the owner of record');
select throws_like(format($$update public.roles set permissions = array['*', 'ghost.key'] where id = %L$$, :'d_role'), 'ORG_UNKNOWN_PERMISSION%', 'direct role update cannot grant the wildcard');
select throws_like(format($$update public.roles set permissions = array['billing.manage'] where id = %L$$, :'d_role'), 'FORBIDDEN%', 'direct role update cannot grant permissions the author lacks');
select throws_like(format($$insert into public.roles (organization_id, key, name, is_system, permissions) values (%L, 'ghost', 'Ghost', false, array['ghost.key'])$$, :'org_d'), 'ORG_UNKNOWN_PERMISSION%', 'direct role insert validates permission keys');
select throws_like(format($$insert into public.roles (organization_id, key, name, is_system, permissions) values (%L, 'admin', 'Admin again', false, array['pos.use'])$$, :'org_d'), 'ORG_ROLE_KEY_TAKEN%', 'direct role insert cannot shadow a system role key');
-- What the production SuspendMember / SetMemberBranches path does still works for ordinary seats
update public.organization_members set status = 'suspended', branch_ids = array[tests.default_branch(:'org_d'::uuid)] where id = :'d_cashier_member'::uuid;
select is((select status from public.organization_members where id = :'d_cashier_member'::uuid), 'suspended', 'direct suspension of an ordinary member still works');
update public.roles set permissions = array['pos.use', 'invoice.view', 'pos.use'] where id = :'d_role'::uuid;
select is((select permissions from public.roles where id = :'d_role'::uuid), array['invoice.view', 'pos.use'], 'direct role update is normalised against the catalog');
select tests.clear_auth();

-- A second owner lets the founder step down through the direct path; the remaining owner is then protected
select tests.create_user('orgs-direct-coowner@example.com') as d_coowner \gset
select tests.add_member(:'org_d'::uuid, :'d_coowner'::uuid, 'owner') as d_coowner_member \gset
update public.organization_members set role_id = :'d_role'::uuid where id = :'d_cashier_member'::uuid;
select tests.authenticate_as(:'d_owner'::uuid);
update public.organization_members set role_id = :'admin_role'::uuid where id = :'d_owner_member'::uuid;
select is((select role_id from public.organization_members where id = :'d_owner_member'::uuid), :'admin_role'::uuid, 'owner steps down directly while another owner exists');
select throws_like(format($$update public.organization_members set status = 'suspended' where id = %L$$, :'d_coowner_member'), 'ORG_LAST_OWNER_REQUIRED%', 'direct update cannot suspend the last owner');
select throws_like(format($$update public.organization_members set role_id = %L where id = %L$$, :'cashier_role', :'d_coowner_member'), 'ORG_LAST_OWNER_REQUIRED%', 'direct update cannot demote the last owner');
select throws_like(format($$delete from public.organization_members where id = %L$$, :'d_coowner_member'), 'ORG_LAST_OWNER_REQUIRED%', 'direct delete cannot remove the last owner');
select throws_like(format($$update public.organization_members set role_id = %L where id = %L$$, :'owner_role', :'d_owner_member'), 'FORBIDDEN%', 'demoted founder cannot promote self back directly');
select throws_like(format($$update public.organization_members set organization_id = %L where id = %L$$, :'org_a', :'d_owner_member'), 'FORBIDDEN%', 'a seat cannot be moved to another organization');
select throws_like(format($$delete from public.roles where id = %L$$, :'d_role'), 'ORG_ROLE_IN_USE%', 'direct delete cannot remove a role that is in use');
select tests.clear_auth();
-- Definer functions and the service context are exempt: the SQL functions enforce their own rules
update public.organization_members set role_id = :'owner_role'::uuid where id = :'d_owner_member'::uuid;
select is((select role_id from public.organization_members where id = :'d_owner_member'::uuid), :'owner_role'::uuid, 'service context bypasses the direct-write guard');

-- -----------------------------------------------------------------------------
-- Closure
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'admin_a'::uuid);
select throws_like(format($$select public.org_request_closure(null, %L, null)$$, :'org_a'), 'FORBIDDEN%', 'admin without organization.close cannot request closure');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select public.org_request_closure(null, :'org_a'::uuid, now() + interval '30 days') as closure_row \gset
select (:'closure_row'::jsonb ->> 'id') as closure_a \gset
select is(:'closure_row'::jsonb ->> 'status', 'pending', 'closure request is pending');
select isnt((select closure_requested_at from public.organizations where id = :'org_a'::uuid), null, 'closure_requested_at is stamped');
select throws_like(format($$select public.org_request_closure(null, %L, null)$$, :'org_a'), 'ORG_CLOSURE_ALREADY_REQUESTED%', 'second closure request is refused');
select is(public.org_cancel_closure(:'org_a'::uuid, :'closure_a'::uuid) ->> 'status', 'cancelled', 'closure request can be cancelled');
select is((select closure_requested_at from public.organizations where id = :'org_a'::uuid), null, 'cancel clears closure_requested_at');
select public.org_request_closure(null, :'org_a'::uuid, now() + interval '30 days') as closure_row2 \gset
select (:'closure_row2'::jsonb ->> 'id') as closure_a2 \gset
select throws_ok(format($$select public.org_complete_closure(%L, %L)$$, :'closure_a2', gen_random_uuid()), '42501', null, 'members cannot complete closure');
select tests.clear_auth();
select tests.authenticate_as(:'padmin'::uuid);
select is(public.org_complete_closure(:'closure_a2'::uuid, gen_random_uuid()) ->> 'status', 'completed', 'platform admin completes closure');
select tests.clear_auth();
select is((select status from public.organizations where id = :'org_a'::uuid), 'closed', 'organization is closed after the export');
select throws_like(format($$select public.org_complete_closure(%L, %L)$$, :'closure_a2', gen_random_uuid()), 'INVALID_STATE_TRANSITION%', 'completing twice is refused');
select tests.authenticate_as(:'owner_b'::uuid);
select public.org_request_closure(null, :'org_b'::uuid, null) ->> 'id' as closure_b2 \gset
select tests.clear_auth();
select is(public.org_complete_closure(:'closure_b2'::uuid, gen_random_uuid()) ->> 'status', 'completed', 'service role (export worker) completes closure');
select is((select status from public.organizations where id = :'org_b'::uuid), 'closed', 'worker completion closes the organization');

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges hand anon, authenticated and service_role EXECUTE on every
-- new function and every privilege on every new table, so the migration revokes each by name and
-- grants back exactly its callers. The matrix lists every org_* function; an unlisted one fails.
-- -----------------------------------------------------------------------------
with matrix(fn, anon_may, authenticated_may, service_may) as (values
  ('public.org_slug_available(text)', true, true, true),
  ('public.org_public_profile(text)', true, true, true),
  ('public.org_create_organization(text, text, text, text, text[], text, text, char, jsonb, text[])', false, true, false),
  ('public.org_update_settings(uuid, text, jsonb, integer, jsonb)', false, true, false),
  ('public.org_mark_sample_data_loaded(uuid, timestamptz, jsonb)', false, true, false),
  ('public.org_complete_onboarding_step(uuid, text, jsonb)', false, true, false),
  ('public.org_create_branch(uuid, uuid, text, text, jsonb, double precision, double precision, text, text, jsonb, text)', false, true, false),
  ('public.org_invite_member(uuid, uuid, text, text, uuid, uuid[], timestamptz)', false, true, false),
  ('public.org_change_member_role(uuid, uuid, uuid)', false, true, false),
  ('public.org_remove_member(uuid, uuid)', false, true, false),
  ('public.org_create_custom_role(uuid, uuid, text, text, text, text[])', false, true, false),
  ('public.org_update_custom_role(uuid, uuid, text, text, text[], integer)', false, true, false),
  ('public.org_delete_custom_role(uuid, uuid)', false, true, false),
  ('public.org_request_verification(uuid, uuid, uuid[], text)', false, true, false),
  ('public.org_request_closure(uuid, uuid, timestamptz)', false, true, false),
  ('public.org_cancel_closure(uuid, uuid)', false, true, false),
  ('public.org_complete_closure(uuid, uuid)', false, true, true),
  ('public.org_set_verified(uuid, timestamptz)', false, false, true),
  ('public.org_set_plan_code(uuid, text)', false, false, true),
  ('app.org_guard_member_write(text, public.organization_members, public.organization_members)', false, true, false),
  ('app.org_guard_role_write(text, public.roles, public.roles)', false, true, false),
  ('app.org_protect_columns()', false, false, false),
  ('app.org_members_guard()', false, false, false),
  ('app.org_roles_guard()', false, false, false),
  ('app.org_iso(timestamptz)', false, false, false),
  ('app.org_require_permission(uuid, text)', false, false, false),
  ('app.org_check_settings(jsonb)', false, false, false),
  ('app.org_check_permissions(uuid, text[])', false, false, false),
  ('app.org_onboarding_step_keys()', false, false, false),
  ('app.org_required_onboarding_steps()', false, false, false)
), problems as (
  select r.role || ' ' || m.fn as problem
  from matrix m
  cross join lateral (values ('anon', m.anon_may), ('authenticated', m.authenticated_may), ('service_role', m.service_may)) as r(role, expected)
  where has_function_privilege(r.role, m.fn, 'execute') <> r.expected
  union all
  select 'unlisted ' || p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.proname like 'org\_%'
    and p.oid not in (select m.fn::regprocedure::oid from matrix m)
)
select is((select array_agg(problem order by problem) from problems), null::text[],
  'execute grants match the matrix for every organizations function');
select is(
  (select array_agg(r.role || ' ' || t.tbl || ' ' || p.priv order by t.tbl, r.role, p.priv)
   from (values ('public.organization_settings'), ('public.organization_onboarding_steps'),
                ('public.organization_closure_requests'), ('public.verification_requests')) as t(tbl)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('maintain')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(role)
   where has_table_privilege(r.role, t.tbl, p.priv) <> (r.role = 'authenticated' and p.priv in ('select', 'insert', 'update'))),
  null::text[], 'anon holds no table privilege; members hold select, insert and update, the operations their policies allow');
select tests.authenticate_as_anon();
select throws_ok(format($$select public.org_set_plan_code(%L, 'pro')$$, :'org_a'), '42501', null, 'anonymous callers cannot change a plan code');
select throws_ok(format($$select public.org_set_verified(%L, now())$$, :'org_a'), '42501', null, 'anonymous callers cannot verify an organization');
select throws_ok($$select count(*) from public.organization_settings$$, '42501', null, 'anonymous callers cannot read settings');
select tests.clear_auth();
-- The second line of defence: an anonymous caller has no uid, like the worker, yet is refused by name.
grant execute on function public.org_complete_closure(uuid, uuid) to anon;
select tests.authenticate_as_anon();
select throws_ok(format($$select public.org_complete_closure(%L, %L)$$, gen_random_uuid(), gen_random_uuid()), '42501',
  'FORBIDDEN: platform admin required', 'org_complete_closure refuses anonymous callers even with a stray grant');
select tests.clear_auth();
revoke execute on function public.org_complete_closure(uuid, uuid) from anon;

select * from finish();
rollback;
