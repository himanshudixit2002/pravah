import { type SupabaseClient } from '@supabase/supabase-js';
import { OrganizationVerified, SubscriptionChanged, VerificationDecided } from '@pravah/events';
import { FixedClock, MemoryLogger, asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  applyVerificationDecisionHandler,
  markVerifiedHandler,
} from '../../application/handlers/mark-verified';
import { syncPlanCodeHandler } from '../../application/handlers/sync-plan-code';
import { Branch } from '../../domain/branch';
import { Invite } from '../../domain/invite';
import { Membership } from '../../domain/membership';
import { Organization } from '../../domain/organization';
import { defaultSections } from '../../domain/settings';
import { SYSTEM_ROLE_SEEDS } from '../in-memory/seed-data';
import { createSupabaseOrganizations } from '../factories';
import { SupabaseOrganizationRepository } from './organization-repository';
import { outboxAppendedBySql } from './publisher';
import { BranchRowSchema, OrganizationRowSchema, toBranchProps, toOrganizationProps } from './rows';
import { branchRow, organizationRow } from './rows.test';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const USER = asId<'UserId'>('22222222-2222-4222-8222-222222222222') as UserId;

interface Call {
  readonly kind: 'from' | 'rpc';
  readonly target: string;
  readonly args?: unknown;
  readonly ops: { op: string; args: unknown[] }[];
}

interface Response {
  data?: unknown;
  error?: { message: string; code?: string } | null;
  count?: number | null;
}

/** Minimal thenable stand-in for PostgREST builders: records the chain, answers from a script. */
function fakeClient(respond: (call: Call) => Response): { client: SupabaseClient; calls: Call[] } {
  const calls: Call[] = [];
  const builder = (call: Call) => {
    const chain: Record<string, unknown> = {
      then(resolve: (value: Response) => unknown) {
        return Promise.resolve(respond(call)).then(resolve);
      },
    };
    for (const op of [
      'select',
      'eq',
      'is',
      'or',
      'gte',
      'order',
      'limit',
      'maybeSingle',
      'single',
      'update',
    ]) {
      chain[op] = (...args: unknown[]) => {
        call.ops.push({ op, args });
        return chain;
      };
    }
    return chain;
  };
  const client = {
    from: (table: string) => {
      const call: Call = { kind: 'from', target: table, ops: [] };
      calls.push(call);
      return builder(call);
    },
    rpc: (fn: string, args: unknown) => {
      const call: Call = { kind: 'rpc', target: fn, args, ops: [] };
      calls.push(call);
      return builder(call);
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

function organization(version = 3): Organization {
  const parsed = OrganizationRowSchema.parse(organizationRow);
  return Organization.rehydrate({ ...toOrganizationProps(parsed), version });
}

describe('Supabase adapters (query building and mapping)', () => {
  it('organization repository reads, saves with version check and answers slug availability', async () => {
    const { client, calls } = fakeClient((call) => {
      if (call.kind === 'rpc' && call.target === 'org_slug_available') return { data: false };
      if (call.target === 'org_set_verified')
        return { data: { ...organizationRow, verified_at: '2026-05-01T00:00:00+00:00' } };
      if (call.target === 'org_set_plan_code')
        return { data: { ...organizationRow, plan_code: 'growth' } };
      if (call.ops.some((o) => o.op === 'update')) return { data: null };
      return { data: organizationRow };
    });
    const { deps } = createSupabaseOrganizations({
      supabase: client,
      entitlements: {
        can: () => Promise.resolve(true),
        limit: () => Promise.resolve({ key: 'staff', limit: null, used: 0, remaining: null }),
      },
    });
    const found = await deps.organizations.findById(ORG);
    expect(found.ok && found.value?.props.slug).toBe('chai-point');
    expect(calls[0]).toMatchObject({ kind: 'from', target: 'organizations' });
    expect(calls[0]?.ops.map((o) => o.op)).toEqual(['select', 'eq', 'is', 'maybeSingle']);
    expect(calls[0]?.ops[2]?.args).toEqual(['deleted_at', null]);
    const bySlug = await deps.organizations.findBySlug('chai-point');
    expect(bySlug.ok && bySlug.value?.id).toBe(ORG);
    const taken = await deps.organizations.slugExists('chai-point');
    expect(taken).toEqual({ ok: true, value: true });
    expect(calls[2]).toMatchObject({
      kind: 'rpc',
      target: 'org_slug_available',
      args: { p_slug: 'chai-point' },
    });
    const conflict = await deps.organizations.save(organization(2));
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    const saveCall = calls[3];
    expect(saveCall?.ops.map((o) => o.op)).toEqual(['update', 'eq', 'eq', 'select', 'maybeSingle']);
    expect(saveCall?.ops[2]?.args).toEqual(['version', 2]);
    expect(Object.keys(saveCall?.ops[0]?.args[0] as object)).not.toContain('status');
    expect(deps.publisher).toBe(outboxAppendedBySql);
    await expect(outboxAppendedBySql.publish([])).resolves.toBeUndefined();
    // Lifecycle columns go through the service-role functions, never through the PostgREST update.
    const verified = await deps.organizations.markVerified(ORG, new Date('2026-05-01T00:00:00Z'));
    expect(verified.ok && verified.value.isVerified).toBe(true);
    expect(calls[4]).toMatchObject({
      kind: 'rpc',
      target: 'org_set_verified',
      args: { p_org: ORG, p_at: '2026-05-01T00:00:00.000Z' },
    });
    const planned = await deps.organizations.setPlanCode(ORG, 'growth');
    expect(planned.ok && planned.value.props.planCode).toBe('growth');
    expect(calls[5]).toMatchObject({
      kind: 'rpc',
      target: 'org_set_plan_code',
      args: { p_org: ORG, p_plan_code: 'growth' },
    });
  });

  it('consumed-event handlers persist verified_at and plan_code through the service-role functions', async () => {
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'org_set_verified')
        return { data: { ...organizationRow, verified_at: '2026-05-01T00:00:00+00:00' } };
      if (call.target === 'org_set_plan_code')
        return { data: { ...organizationRow, plan_code: 'growth' } };
      return { data: organizationRow };
    });
    const organizations = new SupabaseOrganizationRepository(client);
    const context = { logger: new MemoryLogger(), attempt: 1 };
    const at = '2026-05-01T00:00:00.000Z';
    const meta = (id: string) => ({ id, occurredAt: new Date(at) });
    const verified = await markVerifiedHandler({ organizations }).handle(
      OrganizationVerified.create({ organizationId: ORG, verifiedAt: at }, meta(USER)),
      context,
    );
    expect(verified.ok).toBe(true);
    expect(calls.map((c) => c.target)).toEqual(['organizations', 'org_set_verified']);
    expect(calls[1]?.args).toEqual({ p_org: ORG, p_at: at });
    const decided = await applyVerificationDecisionHandler({ organizations }).handle(
      VerificationDecided.create(
        {
          organizationId: ORG,
          requestId: USER,
          decision: 'approved',
          reason: null,
          decidedBy: USER,
          decidedAt: at,
        },
        meta(ORG),
      ),
      context,
    );
    expect(decided.ok).toBe(true);
    expect(calls[3]).toMatchObject({ target: 'org_set_verified', args: { p_org: ORG, p_at: at } });
    const synced = await syncPlanCodeHandler({ organizations }).handle(
      SubscriptionChanged.create(
        {
          organizationId: ORG,
          subscriptionId: USER,
          fromPlanCode: 'starter',
          toPlanCode: 'growth',
          status: 'active',
          effectiveAt: at,
          trialEndsAt: null,
          reason: 'upgrade',
        },
        meta(USER),
      ),
      context,
    );
    expect(synced.ok).toBe(true);
    expect(calls[5]).toMatchObject({
      target: 'org_set_plan_code',
      args: { p_org: ORG, p_plan_code: 'growth' },
    });
    // No handler ever issues a PostgREST update: that path cannot write the protected columns.
    expect(calls.some((c) => c.ops.some((o) => o.op === 'update'))).toBe(false);
  });

  it('maps errors, empty results and malformed rows', async () => {
    const { client } = fakeClient((call) => {
      if (call.target === 'organizations')
        return { data: null, error: { message: 'FORBIDDEN: nope', code: '42501' } };
      if (call.target === 'org_public_profile') return { data: null };
      if (call.target === 'branches') return { data: [{ ...branchRow, is_default: 'yes' }] };
      return { data: null };
    });
    const { deps } = createSupabaseOrganizations({
      supabase: client,
      entitlements: {
        can: () => Promise.resolve(true),
        limit: () => Promise.resolve({ key: 'staff', limit: null, used: 0, remaining: null }),
      },
    });
    const forbidden = await deps.organizations.findById(ORG);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    expect(await deps.organizations.getPublicProfile('x')).toEqual({ ok: true, value: null });
    const malformed = await deps.branches.list(ORG);
    expect(!malformed.ok && malformed.error.code).toBe('ROW_SHAPE_INVALID');
    const noRow = await deps.settings.updateSection(
      ORG,
      'fiscal',
      { startMonth: 1 },
      1,
      defaultSections(),
    );
    expect(!noRow.ok && noRow.error.code).toBe('UNEXPECTED');
  });

  it('settings, onboarding and branch adapters call the SQL functions with column names and ids', async () => {
    const sections = defaultSections();
    const settingsRow = {
      organization_id: ORG,
      document_series: sections.documentSeries,
      fiscal: { startMonth: 1 },
      tax: sections.tax,
      locale: sections.locale,
      payment_terms: sections.paymentTerms,
      delivery: sections.delivery,
      templates: sections.templates,
      notification_prefs: sections.notificationPrefs,
      sample_data_loaded_at: null,
      version: 2,
    };
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'org_update_settings' || call.target === 'org_mark_sample_data_loaded')
        return { data: settingsRow };
      if (call.target === 'organization_settings') return { data: settingsRow };
      if (call.target === 'org_complete_onboarding_step')
        return {
          data: {
            steps: [{ step_key: 'profile', completed_at: '2026-04-01T09:00:00+00:00', data: {} }],
            activated: true,
          },
        };
      if (call.target === 'organization_onboarding_steps')
        return { data: [{ step_key: 'profile', completed_at: null }] };
      if (call.target === 'org_create_branch') return { data: branchRow };
      if (call.target === 'branches' && call.ops.some((o) => o.op === 'update'))
        return { data: branchRow };
      if (call.target === 'branches') return { count: 2 };
      return { data: null };
    });
    const { deps } = createSupabaseOrganizations({
      supabase: client,
      entitlements: {
        can: () => Promise.resolve(true),
        limit: () => Promise.resolve({ key: 'staff', limit: null, used: 0, remaining: null }),
      },
    });
    const updated = await deps.settings.updateSection(
      ORG,
      'paymentTerms',
      sections.paymentTerms,
      1,
      sections,
    );
    expect(updated.ok && updated.value.version).toBe(2);
    expect(calls[0]).toMatchObject({
      kind: 'rpc',
      target: 'org_update_settings',
      args: { p_org: ORG, p_section: 'payment_terms', p_expected_version: 1 },
    });
    const got = await deps.settings.get(ORG);
    expect(got.ok && got.value?.section('fiscal').startMonth).toBe(1);
    const marked = await deps.settings.markSampleDataLoaded(
      ORG,
      new Date('2026-05-01T00:00:00Z'),
      sections,
    );
    expect(marked.ok).toBe(true);
    expect(calls[2]).toMatchObject({
      target: 'org_mark_sample_data_loaded',
      args: { p_at: '2026-05-01T00:00:00.000Z' },
    });
    const completion = await deps.onboarding.completeStep(
      ORG,
      'profile',
      {},
      new Date('2026-04-01T09:00:00Z'),
    );
    expect(completion.ok && completion.value.activated).toBe(true);
    // The required-step list and the completion time are the SQL function's, not the caller's.
    expect(calls[3]).toMatchObject({
      target: 'org_complete_onboarding_step',
      args: { p_org: ORG, p_step: 'profile', p_data: {} },
    });
    expect(Object.keys(calls[3]?.args as object)).toEqual(['p_org', 'p_step', 'p_data']);
    expect(completion.ok && completion.value.checklist.step('profile')?.completedAt).toBeInstanceOf(
      Date,
    );
    const checklist = await deps.onboarding.get(ORG);
    expect(checklist.ok && checklist.value.progress.completed).toBe(0);
    const branch = Branch.create({
      id: asId<'BranchId'>(branchRow.id),
      organizationId: ORG,
      name: 'Main',
      code: 'MAIN',
      now: new Date(),
    });
    if (!branch.ok) throw new Error('setup');
    const created = await deps.branches.create(branch.value);
    expect(created.ok && created.value.props.code).toBe('MAIN');
    expect(calls[5]).toMatchObject({
      target: 'org_create_branch',
      args: { p_id: branchRow.id, p_org: ORG, p_code: 'MAIN' },
    });
    expect(await deps.branches.countActive(ORG)).toEqual({ ok: true, value: 2 });
    const saved = await deps.branches.save(
      Branch.rehydrate(toBranchProps(BranchRowSchema.parse(branchRow))),
    );
    expect(saved.ok).toBe(true);
    expect(calls[7]?.ops[0]?.op).toBe('update');
    expect(Object.keys(calls[7]?.ops[0]?.args[0] as object)).not.toContain('code');
  });

  it('membership, role and invite adapters wrap the SQL functions', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const owner = SYSTEM_ROLE_SEEDS[0];
    if (!owner) throw new Error('setup');
    const memberRow = {
      id: '55555555-5555-4555-8555-555555555555',
      organization_id: ORG,
      user_id: USER,
      role_id: owner.id,
      branch_ids: null,
      status: 'active',
      title: null,
      joined_at: '2026-04-01T09:00:00+00:00',
      version: 1,
      created_at: '2026-04-01T09:00:00+00:00',
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    const roleRow = {
      id: owner.id,
      organization_id: null,
      key: 'owner',
      name: 'Owner',
      description: null,
      is_system: true,
      permissions: ['*'],
      version: 1,
      created_at: '2026-04-01T09:00:00+00:00',
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    const inviteRow = {
      id: '66666666-6666-4666-8666-666666666666',
      organization_id: ORG,
      email: 'a@example.com',
      phone: null,
      role_id: owner.id,
      branch_ids: null,
      token: 'f'.repeat(48),
      status: 'pending',
      expires_at: '2026-04-08T09:00:00+00:00',
      invited_by: USER,
      accepted_user_id: null,
      accepted_at: null,
      created_at: '2026-04-01T09:00:00+00:00',
    };
    const { client, calls } = fakeClient((call) => {
      if (call.target === 'org_invite_member') return { data: inviteRow };
      if (call.target === 'org_remove_member')
        return { data: null, error: { message: 'ORG_LAST_OWNER_REQUIRED: remove' } };
      if (call.target === 'org_change_member_role') return { data: memberRow };
      if (call.target === 'accept_invite') return { data: ORG };
      if (call.target === 'organization_members')
        return call.ops.some(
          (o) => o.op === 'select' && (o.args[1] as { head?: boolean } | undefined)?.head,
        )
          ? { count: 1 }
          : { data: memberRow };
      if (call.target === 'roles')
        return call.ops.some((o) => o.op === 'order') ? { data: [roleRow] } : { data: roleRow };
      if (call.target === 'org_delete_custom_role') return { data: null };
      if (call.target === 'permissions')
        return { data: [{ key: 'pos.use', group_key: 'sales', description: 'Use the POS' }] };
      if (call.target === 'organization_invites') return { count: 1 };
      return { data: null };
    });
    const { deps } = createSupabaseOrganizations({
      supabase: client,
      clock,
      entitlements: {
        can: () => Promise.resolve(true),
        limit: () => Promise.resolve({ key: 'staff', limit: null, used: 0, remaining: null }),
      },
    });
    const membership = Membership.rehydrate({
      id: memberRow.id,
      organizationId: ORG,
      userId: USER,
      roleId: owner.id,
      branchIds: null,
      status: 'active',
      title: null,
      joinedAt: clock.now(),
      version: 1,
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });
    const removed = await deps.memberships.remove(membership);
    expect(!removed.ok && removed.error.code).toBe('ORG_LAST_OWNER_REQUIRED');
    expect(calls[0]).toMatchObject({
      target: 'org_remove_member',
      args: { p_org: ORG, p_member_id: memberRow.id },
    });
    const changed = await deps.memberships.changeRole(membership);
    expect(changed.ok && changed.value.roleId).toBe(owner.id);
    expect(await deps.memberships.countActiveOwners(ORG)).toEqual({ ok: true, value: 1 });
    expect(calls[2]?.ops[0]?.args[0]).toContain('roles!inner');
    const accepted = await deps.invites.accept('token', USER);
    expect(accepted.ok && accepted.value.roleKey).toBe('owner');
    expect(accepted.ok && accepted.value.membership.userId).toBe(USER);
    expect(calls[3]).toMatchObject({ target: 'accept_invite', args: { p_token: 'token' } });
    const roles = await deps.roles.list(ORG);
    expect(roles.ok && roles.value[0]?.isOwner).toBe(true);
    expect(calls[6]?.ops.find((o) => o.op === 'or')?.args[0]).toBe(
      `organization_id.is.null,organization_id.eq.${ORG}`,
    );
    expect(await deps.roles.delete(ORG, 'r1')).toEqual({ ok: true, value: undefined });
    const keys = await deps.permissions.keys();
    expect(keys.ok && [...keys.value]).toEqual(['pos.use']);
    const pending = await deps.invites.hasPendingFor(ORG, { email: 'a@example.com', phone: null });
    expect(pending).toEqual({ ok: true, value: true });
    const inviteCall = calls.at(-1);
    expect(inviteCall?.ops.find((o) => o.op === 'gte')?.args).toEqual([
      'expires_at',
      '2026-04-01T09:00:00.000Z',
    ]);
    expect(inviteCall?.ops.find((o) => o.op === 'eq' && o.args[0] === 'email')?.args[1]).toBe(
      'a@example.com',
    );
    const invite = Invite.create({
      id: inviteRow.id,
      organizationId: ORG,
      email: 'a@example.com',
      roleId: owner.id,
      roleKey: 'owner',
      branchIds: null,
      token: 'c'.repeat(48),
      invitedBy: USER,
      now: clock.now(),
    });
    if (!invite.ok) throw new Error('setup');
    const created = await deps.invites.create(invite.value);
    // The SQL function generates the token: the aggregate's one is never sent, the stored one comes back.
    expect(created.ok && created.value.props.token).toBe(inviteRow.token);
    const createCall = calls.at(-1);
    expect(createCall).toMatchObject({ target: 'org_invite_member', args: { p_org: ORG } });
    expect(Object.keys(createCall?.args as object)).not.toContain('p_token');
  });
});
