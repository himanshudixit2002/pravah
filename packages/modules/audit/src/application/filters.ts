import {
  asId,
  err,
  normalizePageRequest,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type OrganizationId,
  type PageRequest,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type AuditFilterInput } from '../contracts/audit-filter';
import { AuditErrors } from '../domain/errors';
import { type AuditFilter, type AuditScope } from '../domain/ports';

/** Seeded by the foundation migration: "View and export the audit log". */
export const AUDIT_VIEW_PERMISSION = 'audit.view';

/**
 * Members need `audit.view` on their organization; platform admins may read any organization
 * they are looking at (RLS grants them the same).
 */
export function requireAuditView(ctx: ActorContext): Result<OrganizationId> {
  const organization = requireOrganization(ctx);
  if (!organization.ok) return organization;
  if (ctx.isPlatformAdmin) return organization;
  const permission = requirePermission(ctx, AUDIT_VIEW_PERMISSION);
  return permission.ok ? organization : permission;
}

export function toAuditFilter(
  input: AuditFilterInput,
  scope: AuditScope,
  organizationId: OrganizationId | null,
): Result<AuditFilter> {
  const from = input.from === undefined ? undefined : new Date(input.from);
  const to = input.to === undefined ? undefined : new Date(input.to);
  if (from && to && from.getTime() >= to.getTime()) {
    return err(AuditErrors.InvalidDateRange({ from: input.from, to: input.to }));
  }
  return ok({
    scope,
    organizationId,
    actorId: input.actorId === undefined ? undefined : asId<'UserId'>(input.actorId),
    actorType: input.actorType,
    action: input.action,
    actionPrefix: input.actionPrefix,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    correlationId: input.correlationId,
    from,
    to,
  });
}

export function toPageRequest(input: {
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}): PageRequest {
  return normalizePageRequest({ limit: input.limit, cursor: input.cursor });
}

export function toUserId(value: string): UserId {
  return asId<'UserId'>(value);
}
