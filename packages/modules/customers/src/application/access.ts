import {
  requireOrganization,
  requirePermission,
  type ActorContext,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';

/** Organization-side guard: an actor, an organization in context and the permission (RLS re-checks). */
export function requireCustomerAccess(
  ctx: ActorContext,
  permission: string,
): Result<OrganizationId> {
  const organization = requireOrganization(ctx);
  if (!organization.ok) return organization;
  const allowed = requirePermission(ctx, permission);
  return allowed.ok ? organization : allowed;
}
