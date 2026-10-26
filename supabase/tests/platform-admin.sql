-- pgTAP: platform-admin. Platform-wide tables are closed to members and owners of every
-- organization, to customers and to anon; platform admins read them and write only through the
-- audited functions (every admin action leaves an audit entry and an admin action row). Also:
-- suspended organizations' members lose app.is_member and friends, the verification and
-- moderation decisions (events, audit dedupe with the audit handlers), settings, taxonomy,
-- reports with rate limits, risk signals, blocklist normalisation, impersonation token hashing
-- and validation, job runs, the guarded health and webhook reads, and the grant matrix.
-- psql does not interpolate :'vars' inside $$ quotes, so dynamic SQL for throws_* uses format().
begin;
select plan(210);

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
select is(
  (select count(*)::integer from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relrowsecurity and c.relname in (
     'platform_settings', 'platform_categories', 'moderation_cases', 'risk_signals', 'blocklist_entries',
     'impersonation_tokens', 'admin_jobs', 'platform_admin_actions')),
  8, 'all eight platform-admin tables exist with RLS enabled');
select has_trigger('public', 'platform_admin_actions', 'platform_admin_actions_immutable', 'admin actions are immutable');
select has_trigger('public', 'moderation_cases', 'moderation_cases_guard', 'direct reports go through the guard');

-- -----------------------------------------------------------------------------
-- Grant matrix (the harness reproduces Supabase's default privileges, so anything not revoked by
-- name would show up here): every function of this module and every table privilege, per role
-- -----------------------------------------------------------------------------
select array[
  'admin_search_businesses', 'admin_business_overview', 'admin_suspend_org', 'admin_reactivate_org', 'admin_log_action',
  'admin_list_verification_requests', 'admin_decide_verification', 'admin_list_platform_admins',
  'admin_grant_platform_admin', 'admin_revoke_platform_admin', 'admin_update_settings', 'platform_public_settings',
  'admin_upsert_category', 'admin_reorder_categories', 'admin_report_content', 'admin_list_moderation_cases',
  'admin_list_my_reports', 'admin_decide_moderation', 'admin_record_risk_signal', 'admin_list_risk_signals',
  'admin_resolve_risk_signal', 'admin_repoint_merged_customers', 'admin_blocklist_match', 'admin_add_to_blocklist',
  'admin_remove_from_blocklist', 'admin_list_blocklist', 'admin_start_impersonation', 'admin_validate_impersonation',
  'admin_end_impersonation', 'admin_record_impersonated_action', 'admin_system_health', 'admin_list_failed_events',
  'admin_retry_event', 'admin_record_job', 'admin_list_job_runs', 'admin_list_webhook_logs', 'admin_list_actions'
]::text[] as public_fns \gset
select array[
  'admin_iso', 'admin_require_platform_admin', 'admin_require_reason', 'admin_normalize_blocklist_value',
  'admin_token_hash', 'admin_actions_immutable', 'admin_record_action', 'admin_log_only', 'admin_business_json',
  'admin_platform_admin_json', 'admin_check_setting', 'admin_check_report_allowed', 'admin_check_my_report',
  'admin_moderation_cases_guard', 'admin_case_json', 'admin_append_risk_signal', 'admin_is_blocked',
  'admin_grant_json', 'admin_usable_token'
]::text[] as app_fns \gset
select is((select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (:'public_fns'::text[])), 37, 'all 37 public functions exist');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = any (:'public_fns'::text[]) and has_function_privilege('anon', p.oid, 'execute')),
  array['platform_public_settings'], 'anon executes only platform_public_settings');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = any (:'public_fns'::text[]) and not has_function_privilege('authenticated', p.oid, 'execute')),
  array['admin_record_job', 'admin_record_risk_signal', 'admin_repoint_merged_customers'],
  'authenticated executes everything but the three worker functions (admin bodies check app.is_platform_admin)');
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = any (:'public_fns'::text[]) and has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_blocklist_match', 'admin_record_impersonated_action', 'admin_record_job', 'admin_record_risk_signal',
        'admin_repoint_merged_customers', 'admin_system_health', 'admin_validate_impersonation', 'platform_public_settings'],
  'the service role executes the worker functions, never the admin console ones');
select is(
  (select array_agg(p.proname::text || ':' || r.rolname order by p.proname, r.rolname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   cross join (values ('anon'), ('authenticated'), ('service_role')) as r(rolname)
   where n.nspname = 'app' and p.proname = any (:'app_fns'::text[]) and has_function_privilege(r.rolname, p.oid, 'execute')),
  array['admin_append_risk_signal:service_role', 'admin_check_my_report:authenticated', 'admin_is_blocked:service_role',
        'admin_normalize_blocklist_value:service_role'],
  'app helpers: only the report self-check for users, three worker helpers for the service role');
select is(
  (select count(*)::integer from (values ('platform_settings'), ('moderation_cases'), ('risk_signals'), ('blocklist_entries'),
     ('impersonation_tokens'), ('admin_jobs'), ('platform_admin_actions')) as t(name)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as priv(name)
   where has_table_privilege('anon', 'public.' || t.name, priv.name)),
  0, 'anon holds no privilege on any closed table');
select table_privs_are('public', 'platform_categories', 'anon', array['SELECT'], 'anon may only select categories');
select table_privs_are('public', 'risk_signals', 'authenticated', array['SELECT'], 'signed-in users may only select risk signals (RLS: admins)');
select table_privs_are('public', 'moderation_cases', 'authenticated', array['INSERT', 'SELECT'], 'signed-in users may select and file reports only');
select ok(not has_table_privilege('service_role', 'public.platform_admin_actions', 'INSERT,UPDATE,DELETE'), 'not even the service role writes the admin log directly');

-- -----------------------------------------------------------------------------
-- Fixtures (superuser): two tenants, a cashier, a customer with no membership, two platform admins
-- -----------------------------------------------------------------------------
select tests.two_tenants('padm') as fixture \gset
select (:'fixture'::jsonb ->> 'ownerA') as owner_a, (:'fixture'::jsonb ->> 'orgA') as org_a,
       (:'fixture'::jsonb ->> 'ownerB') as owner_b, (:'fixture'::jsonb ->> 'orgB') as org_b \gset
select tests.create_user('padm-cashier@example.com') as cashier \gset
select tests.add_member(:'org_a'::uuid, :'cashier'::uuid, 'cashier') as cashier_membership \gset
select tests.create_user('padm-customer@example.com', '+919876500001') as customer \gset
select tests.create_user('padm-admin@example.com') as padmin \gset
select tests.create_user('padm-admin2@example.com') as padmin2 \gset
insert into public.platform_admins (user_id) values (:'padmin'::uuid), (:'padmin2'::uuid);
insert into public.customers (organization_id, display_name) values (:'org_a'::uuid, 'Asha Rao') returning id as cust_a \gset
insert into public.customers (organization_id, display_name) values (:'org_b'::uuid, 'Bina Shah') returning id as cust_b \gset
insert into public.verification_requests (organization_id, document_file_ids, requested_by)
values (:'org_a'::uuid, array[gen_random_uuid()], :'owner_a'::uuid) returning id as vr_a \gset
insert into public.verification_requests (organization_id, document_file_ids, requested_by)
values (:'org_b'::uuid, array[gen_random_uuid()], :'owner_b'::uuid) returning id as vr_b \gset
-- one row in each closed table, written the way the functions would (superuser bypasses RLS)
insert into public.risk_signals (organization_id, kind, subject_type, subject_id, customer_id, score, source)
values (:'org_a'::uuid, 'claim', 'claim', 'claim-seed', :'cust_a'::uuid, 55, 'rewards') returning id as seed_signal \gset
insert into public.blocklist_entries (kind, value, reason) values ('device', 'seed-device', 'seeded') returning id as seed_entry \gset
insert into public.admin_jobs (name, status, finished_at) values ('seed_job', 'ok', date_trunc('milliseconds', now())) returning id as seed_job \gset

-- -----------------------------------------------------------------------------
-- Closed to everyone but platform admins: owners, cashiers, customers and anon
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select is((select count(*) from public.platform_settings), 0::bigint, 'an owner reads no platform settings');
select is((select count(*) from public.risk_signals), 0::bigint, 'an owner reads no risk signals, not even about their business');
select is((select count(*) from public.blocklist_entries), 0::bigint, 'an owner reads no blocklist entries');
select is((select count(*) from public.impersonation_tokens), 0::bigint, 'an owner reads no impersonation tokens');
select is((select count(*) from public.admin_jobs), 0::bigint, 'an owner reads no job runs');
select is((select count(*) from public.platform_admin_actions), 0::bigint, 'an owner reads no admin actions');
select throws_ok($$insert into public.platform_settings (key, value) values ('evil', '1')$$, '42501', null, 'an owner cannot insert settings');
select throws_ok(format($$insert into public.risk_signals (organization_id, kind, subject_type, subject_id, score, source) values (%L, 'claim', 'claim', 'x', 1, 'rewards')$$, :'org_a'), '42501', null, 'an owner cannot insert risk signals');
select throws_ok($$insert into public.blocklist_entries (kind, value, reason) values ('device', 'mine', 'self-block')$$, '42501', null, 'an owner cannot insert blocklist entries');
select throws_ok($$update public.platform_categories set name_en = 'Hacked' where key = 'retail'$$, '42501', null, 'an owner cannot update categories');
select throws_ok($$insert into public.admin_jobs (name) values ('fake_job')$$, '42501', null, 'an owner cannot insert job runs');
select throws_ok(format($$insert into public.platform_admin_actions (admin_user_id, action, target_type, target_id) values (%L, 'x.y', 'x', '1')$$, :'owner_a'), '42501', null, 'an owner cannot forge admin actions');
select throws_like(format($$select public.admin_suspend_org(%L, 'Competitor', null)$$, :'org_b'), 'FORBIDDEN%', 'an owner cannot suspend a business');
select throws_like(format($$select public.admin_decide_verification(%L, 'approved')$$, :'vr_a'), 'FORBIDDEN%', 'an owner cannot approve their own verification');
select throws_like($$select * from public.admin_search_businesses()$$, 'FORBIDDEN%', 'an owner cannot search businesses');
select throws_like(format($$select public.admin_grant_platform_admin(%L, 'Promote myself', null)$$, :'owner_a'), 'FORBIDDEN%', 'an owner cannot make themself a platform admin');
select tests.clear_auth();

select tests.authenticate_as(:'cashier'::uuid);
select is((select count(*) from public.moderation_cases), 0::bigint, 'a cashier reads no moderation cases');
select throws_like(format($$select public.admin_validate_impersonation(%L)$$, repeat('a', 64)), 'FORBIDDEN%', 'a member cannot validate impersonation tokens');
select throws_like(format($$select public.admin_blocklist_match(%L)$$, '[{"kind":"device","value":"seed-device"}]'), 'FORBIDDEN%', 'a member cannot probe the blocklist');
select throws_like($$select public.admin_system_health()$$, 'FORBIDDEN%', 'a member cannot read system health');
select tests.clear_auth();

select tests.authenticate_as(:'customer'::uuid);
select is((select count(*) from public.risk_signals), 0::bigint, 'a customer reads no risk signals');
select is((select count(*) from public.platform_categories), 15::bigint, 'a customer reads the active taxonomy');
select throws_ok(format($$select public.admin_record_risk_signal(%L, 'claim', 'claim', 'c1', null, 99, '{}', 'rewards', null)$$, :'org_a'), '42501', null, 'a customer cannot record risk signals');
select tests.clear_auth();

select tests.authenticate_as_anon();
select throws_ok($$select count(*) from public.risk_signals$$, '42501', null, 'anon cannot read risk signals at all');
select throws_ok($$select count(*) from public.moderation_cases$$, '42501', null, 'anon cannot read moderation cases at all');
select throws_ok($$select count(*) from public.platform_settings$$, '42501', null, 'anon cannot read platform settings');
select is((select count(*) from public.platform_categories), 15::bigint, 'anon reads the 15 active launch categories');
select is(public.platform_public_settings() ->> 'support_email', 'support@pravah.app', 'anon reads the public support email');
select ok(not (public.platform_public_settings() ? 'fees'), 'fees are not public');
select tests.clear_auth();

select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.risk_signals), 1::bigint, 'a platform admin reads risk signals');
select is((select count(*) from public.platform_settings), 6::bigint, 'a platform admin reads every setting');
select is((select count(*) from public.blocklist_entries), 1::bigint, 'a platform admin reads the blocklist');
select throws_ok($$update public.platform_settings set value = '30' where key = 'default_trial_days'$$, '42501', null, 'even platform admins change settings only through the audited function');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Suspension: members of a suspended organization lose every membership helper
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'owner_a'::uuid);
select ok(app.is_member(:'org_a'::uuid), 'owner A is a member of active org A');
select tests.clear_auth();

select tests.authenticate_as(:'padmin'::uuid);
select throws_like(format($$select public.admin_suspend_org(%L, 'no', null)$$, :'org_a'), 'ADMIN_REASON_REQUIRED%', 'suspension needs a reason');
select is(public.admin_suspend_org(:'org_a'::uuid, 'Counterfeit goods', 'corr-suspend') ->> 'status', 'suspended', 'a platform admin suspends org A');
select throws_like(format($$select public.admin_suspend_org(%L, 'Again', null)$$, :'org_a'), 'INVALID_STATE_TRANSITION%', 'a suspended business cannot be suspended again');
select tests.clear_auth();

select is((select count(*) from public.outbox_events where name = 'OrganizationSuspended' and organization_id = :'org_a'::uuid and payload ->> 'reason' = 'Counterfeit goods'), 1::bigint, 'OrganizationSuspended is in the outbox');
select is(
  (select e.event_id from public.audit_entries e where e.action = 'organization.suspended' and e.organization_id = :'org_a'::uuid),
  (select o.id from public.outbox_events o where o.name = 'OrganizationSuspended' and o.organization_id = :'org_a'::uuid),
  'the audit entry carries the event id');
select is((select actor_id from public.audit_entries where action = 'organization.suspended' and organization_id = :'org_a'::uuid), :'padmin'::uuid, 'the admin is the audited actor');
select is((select count(*) from public.platform_admin_actions where action = 'organization.suspended' and target_id = :'org_a' and audit_entry_id is not null), 1::bigint, 'the admin action row links to the audit entry');
-- the audit handler's later call with the same event collapses into the same entry
select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
select is(
  (select id from public.audit_record('organization.suspended', 'organization', :'org_a', :'org_a'::uuid, null, '{}'::jsonb, :'padmin'::uuid, 'user', null, null, 'handler',
    (select o.id from public.outbox_events o where o.name = 'OrganizationSuspended' and o.organization_id = :'org_a'::uuid))),
  (select id from public.audit_entries where action = 'organization.suspended' and organization_id = :'org_a'::uuid),
  'audit.onOrganizationSuspended returns the existing entry instead of a duplicate');
select tests.clear_auth();
select is((select count(*) from public.audit_entries where action = 'organization.suspended'), 1::bigint, 'one audit entry for the suspension');

select tests.authenticate_as(:'owner_a'::uuid);
select ok(not app.is_member(:'org_a'::uuid), 'the owner of a suspended organization is no longer a member');
select ok(not app.has_permission(:'org_a'::uuid, 'invoice.view'), 'and holds no permission there');
select ok(not app.has_branch_access(:'org_a'::uuid, null), 'and has no branch access');
select is((select count(*) from app.member_organization_ids() as ids where ids = :'org_a'::uuid), 0::bigint, 'and the organization leaves the member list');
select is((select count(*) from public.branches where organization_id = :'org_a'::uuid), 0::bigint, 'RLS hides the suspended organization''s rows from its owner');
select tests.clear_auth();
select tests.authenticate_as(:'owner_b'::uuid);
select ok(app.is_member(:'org_b'::uuid), 'members of other organizations are unaffected');
select tests.clear_auth();
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.branches where organization_id = :'org_a'::uuid), 1::bigint, 'platform admins still see the suspended organization');
select is(public.admin_business_overview(:'org_a'::uuid) ->> 'suspension_reason', 'Counterfeit goods', 'the overview shows the suspension reason');
select is(public.admin_reactivate_org(:'org_a'::uuid, 'Appeal accepted', null) ->> 'status', 'active', 'a platform admin reactivates org A');
select throws_like(format($$select public.admin_reactivate_org(%L, 'Twice', null)$$, :'org_a'), 'INVALID_STATE_TRANSITION%', 'an active business cannot be reactivated');
select tests.clear_auth();
select is((select count(*) from public.audit_entries where action = 'organization.reactivated' and organization_id = :'org_a'::uuid), 1::bigint, 'the reactivation is audited');
select is((select count(*) from public.outbox_events where name = 'OrganizationReactivated'), 1::bigint, 'OrganizationReactivated is in the outbox');
select tests.authenticate_as(:'owner_a'::uuid);
select ok(app.is_member(:'org_a'::uuid), 'membership is back after reactivation');
select tests.clear_auth();
-- onboarding organizations keep access; closed ones lose it
update public.organizations set status = 'onboarding' where id = :'org_b'::uuid;
select tests.authenticate_as(:'owner_b'::uuid);
select ok(app.is_member(:'org_b'::uuid), 'members of an onboarding organization keep access');
select tests.clear_auth();
update public.organizations set status = 'closed' where id = :'org_b'::uuid;
select tests.authenticate_as(:'owner_b'::uuid);
select ok(not app.is_member(:'org_b'::uuid), 'members of a closed organization lose access');
select tests.clear_auth();
select tests.authenticate_as(:'padmin'::uuid);
select throws_like(format($$select public.admin_suspend_org(%L, 'Closed shop', null)$$, :'org_b'), 'ADMIN_BUSINESS_CLOSED%', 'a closed business cannot be suspended');
select tests.clear_auth();
update public.organizations set status = 'active' where id = :'org_b'::uuid;

-- -----------------------------------------------------------------------------
-- Business search and overview
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.admin_search_businesses(p_query => 'padm-a')), 1::bigint, 'search matches the slug');
select is((select count(*) from public.admin_search_businesses(p_query => '100%')), 0::bigint, 'LIKE wildcards in the query are literal');
select is((select count(*) from public.admin_search_businesses(p_status => 'active', p_query => 'padm')), 2::bigint, 'search filters by status');
select is((select (r ->> 'member_count')::integer from public.admin_search_businesses(p_query => 'padm-a') as r), 2, 'search counts active members');
select is(public.admin_business_overview(:'org_a'::uuid) ->> 'pending_verification_id', :'vr_a', 'the overview shows the pending verification');
select is(public.admin_business_overview(gen_random_uuid()), null::jsonb, 'an unknown business has no overview');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- Verification decisions
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.admin_list_verification_requests()), 2::bigint, 'the queue lists both pending requests');
select is((select r ->> 'business_slug' from public.admin_list_verification_requests(p_id => :'vr_a'::uuid, p_status => 'all') as r), 'padm-a', 'queue items carry the business');
select throws_like(format($$select public.admin_decide_verification(%L, 'rejected', ' ')$$, :'vr_b'), 'ADMIN_REASON_REQUIRED%', 'a rejection needs a reason');
select is(public.admin_decide_verification(:'vr_a'::uuid, 'approved', null, 'corr-verify') ->> 'status', 'approved', 'a platform admin approves A''s request');
select throws_like(format($$select public.admin_decide_verification(%L, 'rejected', 'Too late')$$, :'vr_a'), 'ADMIN_VERIFICATION_ALREADY_DECIDED%', 'a request is decided once');
select is(public.admin_decide_verification(:'vr_b'::uuid, 'rejected', 'Blurry PAN card') ->> 'reason', 'Blurry PAN card', 'a platform admin rejects B''s request with a reason');
select throws_like(format($$select public.admin_decide_verification(%L, 'approved')$$, gen_random_uuid()), 'ADMIN_VERIFICATION_NOT_FOUND%', 'unknown requests are refused');
select tests.clear_auth();
select is((select array_agg(name order by name) from public.outbox_events where organization_id = :'org_a'::uuid and name in ('VerificationDecided', 'OrganizationVerified')),
  array['OrganizationVerified', 'VerificationDecided'], 'approval emits VerificationDecided and OrganizationVerified');
select is((select count(*) from public.outbox_events where organization_id = :'org_b'::uuid and name = 'OrganizationVerified'), 0::bigint, 'a rejection does not verify');
select is((select decided_by from public.verification_requests where id = :'vr_a'::uuid), :'padmin'::uuid, 'the request records who decided');
select is(
  (select e.event_id from public.audit_entries e where e.action = 'verification.decided' and e.subject_id = :'vr_a'),
  (select o.id from public.outbox_events o where o.name = 'VerificationDecided' and o.organization_id = :'org_a'::uuid),
  'the verification audit entry carries the VerificationDecided id');

-- -----------------------------------------------------------------------------
-- Platform admins
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select is(public.admin_grant_platform_admin(:'customer'::uuid, 'Joined support', null) ->> 'granted_by', :'padmin', 'an admin grants a user platform access');
select throws_like(format($$select public.admin_grant_platform_admin(%L, 'Twice', null)$$, :'customer'), 'ADMIN_ALREADY_PLATFORM_ADMIN%', 'granting twice is refused');
select throws_like(format($$select public.admin_grant_platform_admin(%L, 'Ghost', null)$$, gen_random_uuid()), 'ADMIN_USER_NOT_FOUND%', 'unknown users are refused');
select throws_like(format($$select public.admin_revoke_platform_admin(%L, 'Leaving', null)$$, :'padmin'), 'ADMIN_CANNOT_REVOKE_SELF%', 'nobody revokes themself');
select is(public.admin_revoke_platform_admin(:'customer'::uuid, 'Left support', null) ->> 'user_id', :'customer', 'an admin revokes another admin');
select throws_like(format($$select public.admin_revoke_platform_admin(%L, 'Again', null)$$, :'customer'), 'ADMIN_NOT_PLATFORM_ADMIN%', 'revoking a non-admin is refused');
select is((select count(*) from public.admin_list_platform_admins()), 2::bigint, 'two platform admins remain');
select tests.clear_auth();
select is((select count(*) from public.audit_entries where action in ('platform_admin.granted', 'platform_admin.revoked') and organization_id is null), 2::bigint, 'grant and revoke are platform-level audit entries');

-- -----------------------------------------------------------------------------
-- Global settings
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select is((select (r ->> 'version')::integer from public.admin_update_settings('[{"key":"default_trial_days","value":21,"expectedVersion":1}]', 'corr-set') as r), 2, 'a setting update bumps its version');
select throws_like($$select * from public.admin_update_settings('[{"key":"default_trial_days","value":30,"expectedVersion":1}]')$$, 'CONFLICT%', 'a stale version is a conflict');
select throws_like($$select * from public.admin_update_settings('[{"key":"default_trial_days","value":999,"expectedVersion":2}]')$$, 'ADMIN_SETTING_INVALID%', 'out-of-range values are refused');
select throws_like($$select * from public.admin_update_settings('[{"key":"fees","value":{"marketplaceCommissionBasisPoints":1.5,"paymentProcessingBasisPoints":0,"fixedFee":{"amount":"0","currency":"INR"}},"expectedVersion":1}]')$$, 'ADMIN_SETTING_INVALID%', 'fees need integer basis points');
select throws_like($$select * from public.admin_update_settings('[{"key":"secret_flag","value":true,"expectedVersion":1}]')$$, 'ADMIN_SETTING_UNKNOWN%', 'unknown keys are refused');
select is((select count(*) from public.admin_update_settings('[{"key":"maintenance","value":{"enabled":true,"message":"Upgrade at 2am"},"expectedVersion":1},{"key":"support_phone","value":"+918800001111","expectedVersion":1}]')), 2::bigint, 'several settings change in one call');
select tests.clear_auth();
select is(public.platform_public_settings() -> 'maintenance' ->> 'message', 'Upgrade at 2am', 'the public view follows the change');
select is((select count(*) from public.audit_entries where action = 'platform_setting.updated'), 3::bigint, 'one audit entry per changed setting');

-- -----------------------------------------------------------------------------
-- Category taxonomy
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select is(public.admin_upsert_category('books', 'retail', 'Books', 'किताबें', 'book-open', 4) ->> 'version', '1', 'an admin creates a sub-category');
select throws_like($$select public.admin_upsert_category('books', 'retail', 'Books', 'किताबें')$$, 'ADMIN_CATEGORY_EXISTS%', 'duplicate keys are refused');
select throws_like($$select public.admin_upsert_category('retail', 'grocery', 'Retail', 'खुदरा', null, 0, true, 1)$$, 'ADMIN_CATEGORY_CYCLE%', 'a category cannot move under its own child');
select public.admin_upsert_category('organic', 'grocery', 'Organic', 'जैविक') as third_level \gset
select throws_like($$select public.admin_upsert_category('vegan', 'organic', 'Vegan', 'शाकाहारी')$$, 'ADMIN_CATEGORY_TOO_DEEP%', 'a third level is allowed, a fourth is refused');
select is(public.admin_upsert_category('books', 'retail', 'Books', 'किताबें', 'book-open', 4, false, 1) ->> 'is_active', 'false', 'an admin deactivates a category');
select throws_like($$select public.admin_upsert_category('books', 'retail', 'Books', 'किताबें', null, 4, true, 1)$$, 'CONFLICT%', 'a stale category version is a conflict');
select is((select array_agg(r ->> 'key' order by (r ->> 'sort_order')::integer) from public.admin_reorder_categories(null, array['services', 'retail', 'food_beverage']) as r),
  array['services', 'retail', 'food_beverage'], 'an admin reorders the roots');
select throws_like($$select * from public.admin_reorder_categories('retail', array['grocery'])$$, 'ADMIN_CATEGORY_ORDER_MISMATCH%', 'a reorder must list every sibling');
select tests.clear_auth();
select tests.authenticate_as_anon();
select is((select count(*) from public.platform_categories where key = 'books'), 0::bigint, 'anon does not see the inactive category');
select tests.clear_auth();
-- two creations, one update and one reorder succeeded; refused calls leave no entry
select is((select count(*) from public.audit_entries where action like 'platform_category.%'), 4::bigint, 'every taxonomy change is audited');

-- -----------------------------------------------------------------------------
-- Moderation: reports with limits, decisions, ReviewModerated
-- -----------------------------------------------------------------------------
select gen_random_uuid() as review_id \gset
select tests.authenticate_as(:'customer'::uuid);
select is(public.admin_report_content('review', :'review_id'::uuid, :'org_a'::uuid, 'offensive', 'Slurs') ->> 'status', 'open', 'a customer reports a review');
select throws_like(format($$select public.admin_report_content('review', %L, %L, 'spam')$$, :'review_id', :'org_a'), 'ADMIN_REPORT_DUPLICATE%', 'one open report per reporter and subject');
select throws_like(format($$select public.admin_report_content('business', %L, %L, 'fraud')$$, :'org_b', :'org_a'), 'VALIDATION_FAILED%', 'a business report must name the business itself');
select throws_ok(format($$insert into public.moderation_cases (subject_type, subject_id, organization_id, reporter_user_id, reason) values ('listing', gen_random_uuid(), %L, %L, 'spam')$$, :'org_a', :'owner_a'), '42501', null, 'nobody files a report in someone else''s name');
select tests.clear_auth();
select tests.authenticate_as(:'cashier'::uuid);
insert into public.moderation_cases (subject_type, subject_id, organization_id, reporter_user_id, reason)
values ('review', :'review_id'::uuid, :'org_a'::uuid, :'cashier'::uuid, 'spam');
select is((select count(*) from public.moderation_cases), 1::bigint, 'a direct report through RLS works and stays private to its reporter');
select throws_ok(format($$update public.moderation_cases set status = 'dismissed' where reporter_user_id = %L$$, :'cashier'), '42501', null, 'reporters cannot decide their own reports');
select tests.clear_auth();
-- the rate limit applies to the RPC and to direct inserts alike
update public.platform_settings set value = '2' where key = 'report_rate_limit_per_hour';
select tests.authenticate_as(:'customer'::uuid);
select is(public.admin_report_content('listing', gen_random_uuid(), :'org_a'::uuid, 'misleading') ->> 'status', 'open', 'the second report this hour is accepted');
select throws_like(format($$select public.admin_report_content('listing', gen_random_uuid(), %L, 'misleading')$$, :'org_a'), 'ADMIN_REPORT_RATE_LIMITED%', 'the third report this hour is rate limited');
select throws_like(format($$insert into public.moderation_cases (subject_type, subject_id, organization_id, reporter_user_id, reason) values ('listing', gen_random_uuid(), %L, %L, 'spam')$$, :'org_a', :'customer'), 'ADMIN_REPORT_RATE_LIMITED%', 'direct inserts are rate limited too');
select tests.clear_auth();
select tests.authenticate_as_anon();
select throws_ok(format($$select public.admin_report_content('review', gen_random_uuid(), %L, 'spam')$$, :'org_a'), '42501', null, 'anon cannot report');
select tests.clear_auth();

select tests.authenticate_as(:'padmin'::uuid);
select id as case_one from public.moderation_cases where reporter_user_id = :'customer'::uuid and subject_id = :'review_id'::uuid \gset
select is((select (r ->> 'open_reports_for_subject')::integer from public.admin_list_moderation_cases(p_subject_type => 'review') as r limit 1), 2, 'the queue counts open reports per subject');
select throws_like(format($$select public.admin_decide_moderation(%L, 'actioned', null, 'No action')$$, :'case_one'), 'VALIDATION_FAILED%', 'actioning needs hide or remove');
select is((public.admin_decide_moderation(:'case_one'::uuid, 'actioned', 'remove', 'Hate speech', 'corr-mod') ->> 'closed_reports')::integer, 2, 'deciding one report closes every open report of the review');
select throws_like(format($$select public.admin_decide_moderation(%L, 'dismissed')$$, :'case_one'), 'ADMIN_MODERATION_ALREADY_DECIDED%', 'a decided report cannot be decided again');
select tests.clear_auth();
select is((select payload ->> 'action' from public.outbox_events where name = 'ReviewModerated'), 'removed', 'ReviewModerated carries the removal');
select is(
  (select e.event_id from public.audit_entries e where e.action = 'review.moderated'),
  (select o.id from public.outbox_events o where o.name = 'ReviewModerated'),
  'the moderation audit entry carries the ReviewModerated id');
select is((select count(*) from public.moderation_cases where subject_id = :'review_id'::uuid and status = 'actioned' and decided_by = :'padmin'::uuid), 2::bigint, 'both reports record the decision');

-- -----------------------------------------------------------------------------
-- Risk signals and blocklists
-- -----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select public.admin_record_risk_signal(:'org_a'::uuid, 'claim', 'claim', 'claim-77', :'cust_a'::uuid, 88, '{"velocity":6}', 'rewards', 'claim:77') ->> 'id' as signal_one \gset
select is(public.admin_record_risk_signal(:'org_a'::uuid, 'claim', 'claim', 'claim-77', :'cust_a'::uuid, 99, '{}', 'rewards', 'claim:77') ->> 'id', :'signal_one', 'the sink is idempotent per source and key');
select throws_ok(format($$select public.admin_record_risk_signal(%L, 'claim', 'claim', 'claim-78', %L, 50, '{}', 'rewards', null)$$, :'org_a', :'cust_b'), '23503', null, 'a signal cannot name another organization''s customer');
select throws_ok(format($$select public.admin_record_risk_signal(%L, 'claim', 'claim', 'claim-79', null, 101, '{}', 'rewards', null)$$, :'org_a'), '23514', null, 'scores stay within 0-100');
select is(public.admin_record_risk_signal(null, 'login', 'user', :'customer', null, 70, '{}', 'identity', null) ->> 'organization_id', null, 'platform-level login signals have no organization');
select tests.clear_auth();

select tests.authenticate_as(:'padmin'::uuid);
select is((select r ->> 'id' from public.admin_list_risk_signals(p_organization_id => :'org_a'::uuid) as r limit 1), :'signal_one', 'triage lists the highest score first');
select throws_like(format($$select public.admin_resolve_risk_signal(%L, 'blocked', 'Fraud ring', '[]')$$, :'signal_one'), 'VALIDATION_FAILED%', 'blocking needs blocklist entries');
select throws_like(format($$select public.admin_resolve_risk_signal(%L, 'blocked', 'Fraud ring', '[{"kind":"ip","value":"999.1.1.1"}]')$$, :'signal_one'), 'ADMIN_BLOCKLIST_VALUE_INVALID%', 'invalid values are refused');
select is(
  (select jsonb_agg(e ->> 'value' order by e ->> 'kind') from jsonb_array_elements(
     public.admin_resolve_risk_signal(:'signal_one'::uuid, 'blocked', 'Same device on forty claims',
       '[{"kind":"phone","value":"098765 43210"},{"kind":"ip","value":"2001:0DB8::0001"}]', 'corr-risk') -> 'entries') as e),
  '["2001:db8::1", "+919876543210"]'::jsonb, 'blocking adds normalised blocklist entries');
select throws_like(format($$select public.admin_resolve_risk_signal(%L, 'resolved', 'Again')$$, :'signal_one'), 'ADMIN_RISK_SIGNAL_RESOLVED%', 'a signal is resolved once');
select is((select status from public.risk_signals where id = :'signal_one'::uuid), 'blocked', 'the signal is blocked');
select tests.clear_auth();
select is((select count(*) from public.outbox_events where name = 'RiskSignalResolved' and payload ->> 'resolution' = 'blocked'), 1::bigint, 'RiskSignalResolved is in the outbox');
select is((select count(*) from public.audit_entries where action = 'risk_signal.resolved' and organization_id = :'org_a'::uuid), 1::bigint, 'the resolution is audited');

select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is((select count(*) from public.admin_blocklist_match('[{"kind":"phone","value":"+91 98765-43210"},{"kind":"phone","value":"9876543210"},{"kind":"email","value":"clean@example.com"}]')), 1::bigint, 'anti-fraud matches every spelling of a blocked phone once');
select is((select count(*) from public.admin_blocklist_match('[{"kind":"ip","value":"2001:db8:0:0:0:0:0:1"}]')), 1::bigint, 'IPv6 spellings match the canonical entry');
select ok(app.admin_is_blocked('phone', '09876543210'), 'app.admin_is_blocked serves other modules'' SQL');
select tests.clear_auth();
insert into public.customers (organization_id, display_name) values (:'org_a'::uuid, 'Asha R.') returning id as cust_a2 \gset
select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.admin_repoint_merged_customers(:'org_a'::uuid, :'cust_a2'::uuid, array[:'cust_a'::uuid]), 2, 'CustomerMerged repoints the loser''s signals to the survivor');
select is(public.admin_repoint_merged_customers(:'org_a'::uuid, :'cust_a2'::uuid, array[:'cust_a'::uuid]), 0, 'repointing twice changes nothing');
select tests.clear_auth();

select is(app.admin_normalize_blocklist_value('phone', '0091 98765 43210'), '+919876543210', 'phone normalisation handles the 00 prefix');
select is(app.admin_normalize_blocklist_value('phone', '+91 12345 67890'), null, 'invalid Indian numbers are refused');
select is(app.admin_normalize_blocklist_value('email', '  Fraud@Example.COM '), 'fraud@example.com', 'emails are lower-cased');
select is(app.admin_normalize_blocklist_value('ip', '::FFFF:0102:0304'), '::ffff:1.2.3.4', 'IPv4-mapped addresses print as Postgres does');
select throws_ok($$insert into public.blocklist_entries (kind, value, reason) values ('email', 'Mixed@Case.com', 'raw value')$$, '23514', null, 'the table refuses values that are not normalised');

select tests.authenticate_as(:'padmin'::uuid);
select is(public.admin_add_to_blocklist('email', ' Bulk@Spam.IN ', 'Bulk fake claims') ->> 'value', 'bulk@spam.in', 'an admin blocks a normalised email');
select throws_like($$select public.admin_add_to_blocklist('email', 'bulk@spam.in', 'Again')$$, 'ADMIN_BLOCKLIST_ENTRY_EXISTS%', 'duplicates are refused');
select throws_like($$select public.admin_add_to_blocklist('device', 'dev-x', 'Bots', now() - interval '1 day')$$, 'ADMIN_BLOCKLIST_VALUE_INVALID%', 'expiry must be in the future');
select is((public.admin_remove_from_blocklist(:'seed_entry'::uuid, 'Appeal accepted') ->> 'value'), 'seed-device', 'an admin removes an entry');
select throws_like(format($$select public.admin_remove_from_blocklist(%L, 'Again')$$, :'seed_entry'), 'ADMIN_BLOCKLIST_ENTRY_NOT_FOUND%', 'removing twice is refused');
select tests.clear_auth();
select is((select count(*) from public.audit_entries where action in ('blocklist_entry.added', 'blocklist_entry.removed')), 2::bigint, 'blocklist changes are audited');

-- -----------------------------------------------------------------------------
-- "View as" impersonation tokens
-- -----------------------------------------------------------------------------
select tests.authenticate_as(:'padmin'::uuid);
select throws_like(format($$select public.admin_start_impersonation(%L, %L, '  ', 'Support')$$, :'org_a', :'owner_a'), 'ADMIN_CONSENT_REQUIRED%', 'impersonation needs a consent reference');
select throws_like(format($$select public.admin_start_impersonation(%L, %L, 'T-1', 'Support')$$, :'org_a', :'customer'), 'ADMIN_IMPERSONATION_TARGET_INVALID%', 'the target must be an active member');
select public.admin_start_impersonation(:'org_a'::uuid, :'owner_a'::uuid, 'TICKET-4411', 'Invoice totals look wrong', null, null, 'corr-imp') as started \gset
select ok((:'started'::jsonb ->> 'token') ~ '^[0-9a-f]{64}$', 'the raw token is returned once');
select is((:'started'::jsonb ->> 'expires_at')::timestamptz, (select expires_at from public.impersonation_sessions where id = (:'started'::jsonb ->> 'session_id')::uuid), 'the token lives exactly as long as the audit session');
select is((select expires_at - started_at from public.impersonation_sessions where id = (:'started'::jsonb ->> 'session_id')::uuid), interval '30 minutes', 'sessions are time-boxed to 30 minutes');
select is((public.admin_validate_impersonation(:'started'::jsonb ->> 'token') ->> 'target_user_id'), :'owner_a', 'the admin who started it validates the token');
select tests.clear_auth();
select is((select token_hash from public.impersonation_tokens where id = (:'started'::jsonb ->> 'token_id')::uuid), encode(sha256(convert_to(:'started'::jsonb ->> 'token', 'UTF8')), 'hex'), 'only the SHA-256 of the token is stored');
select is(app.admin_token_hash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'the hash matches the TypeScript hasher''s test vector');
select is((select count(*) from public.audit_entries where action = 'platform.impersonation.started' and organization_id = :'org_a'::uuid), 1::bigint, 'starting is audited by the audit module');
select tests.authenticate_as(:'padmin2'::uuid);
select throws_like(format($$select public.admin_validate_impersonation(%L)$$, :'started'::jsonb ->> 'token'), 'FORBIDDEN%', 'another admin cannot use the token');
select tests.clear_auth();
select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is((public.admin_validate_impersonation(:'started'::jsonb ->> 'token') ->> 'admin_user_id'), :'padmin', 'the service role validates for buildActorContext');
select throws_like(format($$select public.admin_validate_impersonation(%L)$$, repeat('b', 64)), 'ADMIN_IMPERSONATION_TOKEN_INVALID%', 'an unknown token is invalid');
select ok((public.admin_record_impersonated_action(:'started'::jsonb ->> 'token', 'invoice.viewed', 'invoice', 'inv-42', '{"path":"/app"}') ->> 'audit_entry_id') is not null, 'actions taken while viewing are recorded');
select tests.clear_auth();
select is((select actor_id from public.audit_entries where action = 'platform.impersonation.action'), :'padmin'::uuid, 'the admin is the actor of an impersonated action');
select is((select organization_id from public.audit_entries where action = 'platform.impersonation.action'), :'org_a'::uuid, 'and the entry lands in the target organization');

select tests.authenticate_as(:'padmin'::uuid);
select is((public.admin_end_impersonation(null, :'started'::jsonb ->> 'token') ->> 'ended_at') is not null, true, 'the admin ends the session with the token');
select throws_like(format($$select public.admin_validate_impersonation(%L)$$, :'started'::jsonb ->> 'token'), 'ADMIN_IMPERSONATION_ENDED%', 'an ended token no longer validates');
select throws_like(format($$select public.admin_end_impersonation(null, %L)$$, :'started'::jsonb ->> 'token'), 'ADMIN_IMPERSONATION_ENDED%', 'ending twice is refused');
select public.admin_start_impersonation(:'org_a'::uuid, :'cashier'::uuid, 'TICKET-4412', 'Till question') as started2 \gset
select tests.clear_auth();
select is((select status from public.impersonation_sessions where id = (:'started'::jsonb ->> 'session_id')::uuid), 'ended', 'ending also ends the audit session');
update public.impersonation_tokens set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'
where id = (:'started2'::jsonb ->> 'token_id')::uuid;
select tests.authenticate_as(:'padmin'::uuid);
select throws_like(format($$select public.admin_validate_impersonation(%L)$$, :'started2'::jsonb ->> 'token'), 'ADMIN_IMPERSONATION_EXPIRED%', 'an expired token no longer validates');
select tests.clear_auth();

-- revoking an admin ends their open sessions
select tests.authenticate_as(:'padmin2'::uuid);
select public.admin_start_impersonation(:'org_a'::uuid, :'owner_a'::uuid, 'TICKET-4413', 'Second opinion') as started3 \gset
select tests.clear_auth();
select tests.authenticate_as(:'padmin'::uuid);
select is(public.admin_revoke_platform_admin(:'padmin2'::uuid, 'Left the team') ->> 'user_id', :'padmin2', 'an admin with an open session is revoked');
select tests.clear_auth();
select isnt((select ended_at from public.impersonation_tokens where id = (:'started3'::jsonb ->> 'token_id')::uuid), null, 'their open token is ended');
select is((select status from public.impersonation_sessions where id = (:'started3'::jsonb ->> 'session_id')::uuid), 'ended', 'and their audit session too');

-- -----------------------------------------------------------------------------
-- Job runs, health, failed events, webhook logs
-- -----------------------------------------------------------------------------
select gen_random_uuid() as run_id \gset
select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select is(public.admin_record_job(:'run_id'::uuid, 'voucher_expiry', 'running') ->> 'status', 'running', 'a job run starts');
select is(public.admin_record_job(:'run_id'::uuid, 'voucher_expiry', 'running') ->> 'id', :'run_id', 'a repeated start returns the same run');
select is(public.admin_record_job(:'run_id'::uuid, 'voucher_expiry', 'ok', null, null, null, '{"expired":12}') ->> 'status', 'ok', 'the run finishes');
select throws_like(format($$select public.admin_record_job(%L, 'voucher_expiry', 'failed', null, null, 'late')$$, :'run_id'), 'ADMIN_JOB_RUN_FINISHED%', 'a finished run cannot finish differently');
select throws_like(format($$select public.admin_record_job(%L, 'voucher_expiry', 'failed')$$, gen_random_uuid()), 'VALIDATION_FAILED%', 'a failed run needs an error');
select throws_like(format($$select public.admin_record_job(%L, 'voucher_expiry', 'ok')$$, gen_random_uuid()), 'ADMIN_JOB_RUN_NOT_FOUND%', 'finishing an unknown run is refused');
select is(public.admin_record_job(null, 'points_expiry', 'failed', now() - interval '1 minute', null, 'timeout') ->> 'error', 'timeout', 'a one-shot failed run is recorded');
select is((public.admin_system_health() -> 'outbox' ->> 'undispatched')::integer >= 0, true, 'the service role reads system health');
select tests.clear_auth();
select tests.authenticate_as(:'padmin'::uuid);
select throws_ok(format($$select public.admin_record_job(%L, 'voucher_expiry', 'running')$$, gen_random_uuid()), '42501', null, 'platform admins do not record job runs');
select is((select count(*) from public.admin_list_job_runs(p_name => 'voucher_expiry')), 1::bigint, 'job runs are listed by name');
select is((select jsonb_array_length(public.admin_system_health() -> 'jobs')), 3, 'health summarises every job name');
select tests.clear_auth();

insert into public.outbox_events (id, name, version, occurred_at, organization_id, correlation_id, payload, attempts, last_error)
values (gen_random_uuid(), 'InvoiceIssued', 1, now(), :'org_a'::uuid, 'corr-out', '{}', 10, 'handler crashed') returning id as failed_event \gset
select tests.authenticate_as(:'padmin'::uuid);
select is((select r ->> 'id' from public.admin_list_failed_events() as r limit 1), :'failed_event', 'failed events are listed');
select is((public.admin_retry_event(:'failed_event'::uuid) ->> 'event_id'), :'failed_event', 'an admin retries a failed event');
select throws_like(format($$select public.admin_retry_event(%L)$$, :'failed_event'), 'ADMIN_EVENT_NOT_FAILED%', 'a retried event is no longer failed');
select tests.clear_auth();
select is((select attempts from public.outbox_events where id = :'failed_event'::uuid), 0, 'the retry resets the attempts');
select is((select count(*) from public.audit_entries where action = 'outbox_event.retried'), 1::bigint, 'the retry is audited');

select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.admin_list_webhook_logs()), 0::bigint, 'webhook logs are empty until payments installs payment_events');
select tests.clear_auth();
create table public.payment_events (id uuid primary key default gen_random_uuid(), provider text not null, provider_event_id text,
  event_type text not null, payload jsonb not null default '{}', signature_valid boolean, received_at timestamptz not null default now(),
  processed_at timestamptz, processing_error text);
insert into public.payment_events (provider, event_type, processing_error) values ('razorpay', 'payment.failed', 'no invoice');
insert into public.payment_events (provider, event_type, processed_at) values ('razorpay', 'payment.captured', now());
select tests.authenticate_as(:'padmin'::uuid);
select is((select count(*) from public.admin_list_webhook_logs()), 2::bigint, 'webhook logs read payment_events once it exists');
select is((select r ->> 'event_type' from public.admin_list_webhook_logs(p_state => 'failed') as r), 'payment.failed', 'webhook logs filter by state');
select tests.clear_auth();
select tests.authenticate_as(:'owner_a'::uuid);
select throws_like($$select * from public.admin_list_webhook_logs()$$, 'FORBIDDEN%', 'members cannot read webhook logs');
select tests.clear_auth();

-- -----------------------------------------------------------------------------
-- The admin action log: every admin write above left a row; rows never change
-- -----------------------------------------------------------------------------
select is(
  (select count(*) from public.platform_admin_actions a where a.audit_entry_id is null and a.action not in ('plan.overridden')),
  0::bigint, 'every admin action row links to an audit entry');
-- suspend, reactivate, 2 verifications, grant, 2 revokes, 3 settings, 4 taxonomy changes, 1 moderation,
-- 1 risk resolution, 2 blocklist changes, 3 impersonation starts, 1 end, 1 viewed action, 1 retry
select is((select count(*) from public.platform_admin_actions), 24::bigint, 'the admin action log holds every admin write');
select throws_like($$update public.platform_admin_actions set action = 'x.y'$$, 'ADMIN_ACTIONS_IMMUTABLE%', 'admin actions cannot be edited');
select throws_like($$delete from public.platform_admin_actions$$, 'ADMIN_ACTIONS_IMMUTABLE%', 'admin actions cannot be deleted');
select tests.authenticate_as(:'padmin'::uuid);
select is((public.admin_log_action('plan.overridden', 'organization', :'org_a', :'org_a'::uuid, '{"planCode":"pro"}') ->> 'action'), 'plan.overridden', 'plan overrides are logged through admin_log_action');
select throws_like(format($$select public.admin_log_action('organization.suspended', 'organization', %L, %L, '{}')$$, :'org_a', :'org_a'), 'VALIDATION_FAILED%', 'admin_log_action only takes allow-listed actions');
select is((select count(*) from public.admin_list_actions(p_organization_id => :'org_a'::uuid, p_action_prefix => 'organization.')), 2::bigint, 'the log filters by business and action prefix');
select tests.clear_auth();

select * from finish();
rollback;
