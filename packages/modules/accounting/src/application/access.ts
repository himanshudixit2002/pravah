import {
  CommonErrors,
  ensureFeature,
  err,
  hasPermission,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type EntitlementService,
  type FeatureKey,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';

export const PERMISSIONS = {
  view: 'ledger.view',
  post: 'ledger.post',
  lockPeriod: 'period.lock',
  reconcile: 'bank.reconcile',
  /** The accounting policy (approval rule, loyalty point value) is an organisation setting. */
  settings: 'organization.manage',
} as const;

/**
 * Plan features (ADR-0080). The ledger itself is never gated: every business event posts on every
 * plan, so an upgrade needs no backfill. What the plans sell is the tooling on top of it.
 */
export const FEATURES = {
  /** Manual and recurring journals, reversals, periods, opening balances, banking, GST reports, Tally. */
  full: 'accounting.full',
  /** Budgets and the fixed-asset register. */
  advanced: 'accounting.advanced',
} as const satisfies Record<string, FeatureKey>;

/** Reads are open to `ledger.view` holders and to platform admins (support, accountant workspace). */
export function requireView(ctx: ActorContext): Result<void, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.isPlatformAdmin || hasPermission(ctx, PERMISSIONS.view)) return ok();
  return err(CommonErrors.Forbidden({ permission: PERMISSIONS.view }));
}

/**
 * A context with every permission and no actor is the service role: scheduled jobs and the event
 * worker. Owners also hold `'*'`, but always with an actor id.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/** Members need the permission; the service role passes (jobs run without a member). */
export function requirePermissionOrService(
  ctx: ActorContext,
  permission: string,
): Result<void, DomainError> {
  return isServiceContext(ctx) ? ok() : requirePermission(ctx, permission);
}

/** The organisation a job or member acts on. */
export function requireOrganizationOrService(
  ctx: ActorContext,
): Result<OrganizationId, DomainError> {
  if (!isServiceContext(ctx)) return requireOrganization(ctx);
  return ctx.organizationId === null
    ? err(CommonErrors.Forbidden({ reason: 'no organization in context' }))
    : ok(ctx.organizationId);
}

/** Permission, then organisation, then the plan feature: the preamble of a gated command. */
export async function authorizeCommand(
  deps: { readonly entitlements: EntitlementService },
  ctx: ActorContext,
  permission: string,
  feature: FeatureKey | null,
): AsyncResult<OrganizationId> {
  const allowed = requirePermissionOrService(ctx, permission);
  if (!allowed.ok) return allowed;
  const orgId = requireOrganizationOrService(ctx);
  if (!orgId.ok) return orgId;
  if (feature !== null) {
    const entitled = await ensureFeature(deps.entitlements, orgId.value, feature);
    if (!entitled.ok) return entitled;
  }
  return orgId;
}
