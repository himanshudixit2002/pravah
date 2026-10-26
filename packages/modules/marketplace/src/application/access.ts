import {
  CommonErrors,
  err,
  hasPermission,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type DomainError,
  type EntitlementService,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type PlanFlags } from '../domain/directory-entry';

/** Permission keys this context checks (registered by the foundation migration). */
export const PERMISSIONS = {
  storefrontManage: 'storefront.manage',
  announcementPublish: 'announcement.publish',
  organizationManage: 'organization.manage',
  customerView: 'customer.view',
} as const;

/** The worker and jobs: service role, no actor. */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/** Cross-tenant jobs run with the service role only. */
export function requireServiceRole(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return err(CommonErrors.Forbidden({ reason: 'service role only' }));
}

/** Platform curation: a platform admin, or the service role. */
export function requirePlatformAdminOrService(ctx: ActorContext): Result<void, DomainError> {
  if (isServiceContext(ctx)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return ctx.isPlatformAdmin
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'platform admin only' }));
}

/** A member of the organization in context holding `permission`. */
export function requireMemberPermission(
  ctx: ActorContext,
  permission: string,
): Result<OrganizationId, DomainError> {
  const allowed = requirePermission(ctx, permission);
  if (!allowed.ok) return allowed;
  return requireOrganization(ctx);
}

/**
 * Refreshing a listing on demand: the service role, a platform admin, or a manager of that very
 * organization (storefront or company profile editors, after they change something).
 */
export function requireListingAccess(
  ctx: ActorContext,
  organizationId: OrganizationId,
): Result<void, DomainError> {
  if (isServiceContext(ctx) || ctx.isPlatformAdmin) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId !== organizationId) {
    return err(CommonErrors.Forbidden({ reason: 'another organization' }));
  }
  return hasPermission(ctx, PERMISSIONS.storefrontManage) ||
    hasPermission(ctx, PERMISSIONS.organizationManage)
    ? ok()
    : err(CommonErrors.Forbidden({ permission: PERMISSIONS.storefrontManage }));
}

/**
 * Targeting a CRM segment reads customer data, so it also needs `customer.view` (the SQL publish
 * evaluates the segment through `customers_in_segment`, which checks the same key).
 */
export function requireSegmentAccess(
  ctx: ActorContext,
  audience: 'followers' | 'segment',
): Result<void, DomainError> {
  if (audience === 'followers' || isServiceContext(ctx)) return ok();
  return requirePermission(ctx, PERMISSIONS.customerView);
}

export function checkVersion(
  actual: number,
  expected: number,
  record: string,
): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}

/** Priority placement and custom themes are Pro features, read fresh from the plan. */
export async function readPlanFlags(
  entitlements: EntitlementService,
  organizationId: OrganizationId,
): Promise<PlanFlags> {
  const [priority, customTheme] = await Promise.all([
    entitlements.can(organizationId, 'marketplace.priority'),
    entitlements.can(organizationId, 'marketplace.custom_theme'),
  ]);
  return { priority, customTheme };
}
