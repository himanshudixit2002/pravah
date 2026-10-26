import {
  CommonErrors,
  asId,
  err,
  hasPermission,
  ok,
  requireBranchAccess,
  requireOrganization,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import {
  type IssueReferenceType,
  type ReceiptReferenceType,
  type ReservationReferenceType,
  type ReturnReferenceType,
} from '../domain/types';

/** Permission keys this context checks (seeded by the foundation migration). */
export const PERMISSIONS = {
  view: 'inventory.view',
  adjust: 'inventory.adjust',
  transfer: 'inventory.transfer',
  settings: 'organization.manage',
} as const;

/**
 * Who may move stock against which document. The SQL functions hold the same table
 * (`app.inventory_permissions_for`), so a bypassed client meets the same rule.
 */
export const ISSUE_PERMISSIONS: Readonly<Record<IssueReferenceType, readonly string[]>> = {
  invoice: ['invoice.issue', 'pos.use'],
  order: ['order.manage'],
  prize: ['gift.manage'],
};

export const RECEIPT_PERMISSIONS: Readonly<Record<ReceiptReferenceType, readonly string[]>> = {
  goods_receipt: ['purchase.manage'],
  opening: ['inventory.adjust'],
};

export const RETURN_PERMISSIONS: Readonly<Record<ReturnReferenceType, readonly string[]>> = {
  credit_note: ['invoice.void'],
  invoice_void: ['invoice.void'],
  order_return: ['order.manage'],
};

export const RESERVATION_PERMISSIONS: Readonly<
  Record<ReservationReferenceType, readonly string[]>
> = {
  order: ['order.manage'],
  sales_order: ['quotation.manage'],
};

/** Signed in, in an organization, holding at least one of `permissions`. */
export function requireAny(
  ctx: ActorContext,
  permissions: readonly string[],
): Result<OrganizationId, DomainError> {
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  if (!permissions.some((p) => hasPermission(ctx, p))) {
    return err(CommonErrors.Forbidden({ permission: permissions.join(' | ') }));
  }
  return ok(orgId.value);
}

/**
 * `requireAny` plus access to the location. A branch-scoped member must name the location: the
 * default-branch fallback is for full-access members and the worker.
 */
export function requireAt(
  ctx: ActorContext,
  permissions: readonly string[],
  locationId: string | null | undefined,
): Result<OrganizationId, DomainError> {
  const orgId = requireAny(ctx, permissions);
  if (!orgId.ok) return orgId;
  if (locationId === null || locationId === undefined) {
    const scoped = ctx.permissions !== '*' && ctx.branchIds !== null;
    return scoped ? err(CommonErrors.Forbidden({ reason: 'choose a location' })) : orgId;
  }
  const access = requireBranchAccess(ctx, asId<'BranchId'>(locationId));
  return access.ok ? orgId : access;
}
