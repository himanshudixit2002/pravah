import {
  CommonErrors,
  err,
  hasPermission,
  ok,
  requireOrganization,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type Organization } from '../domain/organization';
import { type OrganizationRepository } from '../domain/ports';
import { type Role } from '../domain/role';

export const PERMISSIONS = {
  manage: 'organization.manage',
  close: 'organization.close',
  teamView: 'team.view',
  teamManage: 'team.manage',
} as const;

/** Loads the organization of the current context (not found covers soft-deleted rows). */
export async function loadOrganization(
  repository: OrganizationRepository,
  ctx: ActorContext,
): Promise<Result<Organization, DomainError>> {
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  const found = await repository.findById(orgId.value);
  if (!found.ok) return found;
  if (found.value === null)
    return err(OrganizationErrors.OrganizationNotFound({ organizationId: orgId.value }));
  return ok(found.value);
}

/**
 * Only an owner (wildcard permission) may hand out the owner role; otherwise an admin with
 * `team.manage` could promote themselves.
 */
export function canAssignRole(
  ctx: ActorContext,
  role: Role,
  organizationId: OrganizationId,
): Result<void, DomainError> {
  if (!role.isAssignableTo(organizationId)) {
    return err(OrganizationErrors.RoleNotFound({ roleId: role.id }));
  }
  if (role.isOwner && ctx.permissions !== '*') {
    return err(CommonErrors.Forbidden({ reason: 'only an owner can assign the owner role' }));
  }
  return ok();
}

/** A role may grant only what its author holds; stops privilege escalation through custom roles. */
export function canGrantPermissions(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<void, DomainError> {
  const missing = permissions.filter((p) => !hasPermission(ctx, p));
  return missing.length === 0
    ? ok()
    : err(
        CommonErrors.Forbidden({
          reason: 'cannot grant permissions you do not hold',
          permissions: missing,
        }),
      );
}

export function checkVersion(
  actual: number,
  expected: number,
  record: string,
): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}
