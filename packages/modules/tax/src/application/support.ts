import {
  CommonErrors,
  err,
  hasPermission,
  ok,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';

/** Either permission opens the GST reports: accountants hold `ledger.view`, managers `report.view`. */
export const GST_REPORT_PERMISSIONS = ['report.view', 'ledger.view'] as const;
export const GST_EXPORT_PERMISSION = 'report.export';

/** Validates an input with its contract schema; failures are `VALIDATION_FAILED` with the issues listed. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

/** A signed-in member of an organization holding any of the given permissions. */
export function requireAnyPermission(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<OrganizationId, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.organizationId === null) {
    return err(CommonErrors.Forbidden({ reason: 'no organization in context' }));
  }
  if (!permissions.some((p) => hasPermission(ctx, p))) {
    return err(CommonErrors.Forbidden({ permission: permissions.join(' | ') }));
  }
  return ok(ctx.organizationId);
}

export function requireReportAccess(ctx: ActorContext): Result<OrganizationId, DomainError> {
  return requireAnyPermission(ctx, GST_REPORT_PERMISSIONS);
}
