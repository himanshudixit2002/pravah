import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import {
  type AccountingTreatment,
  type CampaignId,
  type CodeJobId,
  type GrantSourceType,
  type RevokeReason,
  type RewardGrantId,
  type VoucherCodeType,
  type VoucherId,
  type VoucherStatus,
} from './types';

export const VOUCHER_EVENTS = ['issue', 'claim', 'redeem', 'expire', 'revoke'] as const;
export type VoucherEvent = (typeof VOUCHER_EVENTS)[number];

/**
 * generated → issued → claimed → redeemed, or expired or revoked. A rule grant issues straight to a
 * customer; a bulk code (generated, unassigned) can be issued by the business, claimed by a customer
 * into their wallet, or redeemed directly at the counter. Every transition is audited
 * (`voucher_transitions`).
 */
export const voucherStatusMachine = defineStateMachine<VoucherStatus, VoucherEvent>({
  generated: { issue: 'issued', claim: 'claimed', redeem: 'redeemed', expire: 'expired', revoke: 'revoked' },
  issued: { claim: 'claimed', redeem: 'redeemed', expire: 'expired', revoke: 'revoked' },
  claimed: { redeem: 'redeemed', expire: 'expired', revoke: 'revoked' },
  redeemed: {},
  expired: {},
  revoked: {},
});

export const OPEN_VOUCHER_STATUSES: readonly VoucherStatus[] = ['generated', 'issued', 'claimed'];

export type VoucherSourceType = GrantSourceType | 'bulk';

export interface VoucherProps {
  readonly id: VoucherId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly code: string;
  readonly codeType: VoucherCodeType;
  readonly status: VoucherStatus;
  readonly customerId: CustomerId | null;
  readonly value: Money | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly issuedAt: Date | null;
  readonly claimedAt: Date | null;
  readonly redeemedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
  readonly revokeReason: RevokeReason | null;
  readonly sourceType: VoucherSourceType;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: string | null;
  readonly redeemedInvoiceId: string | null;
  readonly redeemedBranchId: string | null;
  readonly qrSignature: string | null;
  readonly grantId: RewardGrantId | null;
  readonly jobId: CodeJobId | null;
  readonly expiryRemindedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface VoucherTransition {
  readonly voucherId: VoucherId;
  readonly organizationId: OrganizationId;
  readonly from: VoucherStatus | null;
  readonly to: VoucherStatus;
  readonly at: Date;
  readonly by: UserId | null;
  readonly reason: string | null;
}

export function isOpen(voucher: VoucherProps): boolean {
  return OPEN_VOUCHER_STATUSES.includes(voucher.status);
}

/** Past its expiry (whatever the stored status says: the expiry job may not have run yet). */
export function isPastExpiry(voucher: VoucherProps, now: Date): boolean {
  return voucher.expiresAt !== null && voucher.expiresAt.getTime() <= now.getTime();
}

export interface VoucherChange {
  readonly voucher: VoucherProps;
  readonly transition: VoucherTransition;
}

/** Applies a lifecycle event, returning the new snapshot and its audit row. */
export function applyVoucherEvent(
  voucher: VoucherProps,
  event: VoucherEvent,
  at: Date,
  by: UserId | null,
  patch: Partial<VoucherProps> = {},
  reason: string | null = null,
): Result<VoucherChange, DomainError> {
  const next = voucherStatusMachine.transition(voucher.status, event);
  if (!next.ok) return next;
  const stamped: Partial<VoucherProps> =
    event === 'issue'
      ? { issuedAt: at }
      : event === 'claim'
        ? { claimedAt: at }
        : event === 'redeem'
          ? { redeemedAt: at }
          : event === 'revoke'
            ? { revokedAt: at }
            : {};
  const updated: VoucherProps = {
    ...voucher,
    ...stamped,
    ...patch,
    status: next.value,
    updatedAt: at,
    version: voucher.version + 1,
  };
  return ok({
    voucher: updated,
    transition: {
      voucherId: voucher.id,
      organizationId: voucher.organizationId,
      from: voucher.status,
      to: next.value,
      at,
      by,
      reason,
    },
  });
}

/** Reads like the SQL guard: a voucher can only move through its machine. */
export function ensureTransition(status: VoucherStatus, event: VoucherEvent): Result<void, DomainError> {
  const next = voucherStatusMachine.transition(status, event);
  return next.ok ? ok() : err(next.error);
}

// Events (built once; the in-memory adapters publish these, SQL appends the same shapes).

export function voucherRedeemedEvent(
  voucher: VoucherProps,
  treatment: AccountingTreatment,
  value: Money,
): PendingEvent<'VoucherRedeemed'> | null {
  if (voucher.customerId === null) return null;
  return pendingEvent('VoucherRedeemed', {
    organizationId: voucher.organizationId,
    voucherId: voucher.id,
    campaignId: voucher.campaignId,
    customerId: voucher.customerId,
    branchId: voucher.redeemedBranchId,
    invoiceId: voucher.redeemedInvoiceId,
    value: value.toJSON(),
    accountingTreatment: treatment,
    redeemedAt: (voucher.redeemedAt ?? voucher.updatedAt).toISOString(),
  });
}

export function voucherExpiredEvent(voucher: VoucherProps, at: Date): PendingEvent<'VoucherExpired'> | null {
  if (voucher.customerId === null) return null;
  return pendingEvent('VoucherExpired', {
    organizationId: voucher.organizationId,
    voucherId: voucher.id,
    campaignId: voucher.campaignId,
    customerId: voucher.customerId,
    expiredAt: at.toISOString(),
  });
}

export function voucherRevokedEvent(
  voucher: VoucherProps,
  reason: RevokeReason,
): PendingEvent<'VoucherRevoked'> | null {
  if (voucher.customerId === null) return null;
  return pendingEvent('VoucherRevoked', {
    organizationId: voucher.organizationId,
    voucherId: voucher.id,
    campaignId: voucher.campaignId,
    customerId: voucher.customerId,
    reason,
    sourceInvoiceId: voucher.sourceInvoiceId,
  });
}

export function voucherExpiringEvent(voucher: VoucherProps): PendingEvent<'VoucherExpiring'> | null {
  if (voucher.customerId === null || voucher.expiresAt === null) return null;
  return pendingEvent('VoucherExpiring', {
    organizationId: voucher.organizationId,
    voucherId: voucher.id,
    campaignId: voucher.campaignId,
    customerId: voucher.customerId,
    value: voucher.value === null ? null : voucher.value.toJSON(),
    expiresAt: voucher.expiresAt.toISOString(),
  });
}
