import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { RewardsErrors } from './errors';
import { type RuleSet } from './rules/types';
import {
  COUPON_STATUSES,
  COUPON_TYPES,
  isOneOf,
  type CampaignId,
  type CodeJobId,
  type CouponId,
  type CouponStatus,
  type CouponType,
} from './types';

/** Hand-picked coupon codes ("DIWALI10"): upper-case letters, digits and dashes. */
export const CUSTOM_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{3,31}$/;
export const MAX_COUPON_USES = 10_000_000;

export interface CouponProps {
  readonly id: CouponId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly code: string;
  readonly type: CouponType;
  /** Null means unlimited (public and multi coupons). */
  readonly maxUses: number | null;
  readonly usedCount: number;
  readonly customerId: CustomerId | null;
  /** The coupon's own discount rules; null uses the campaign's rules. */
  readonly discount: RuleSet | null;
  readonly status: CouponStatus;
  readonly expiresAt: Date | null;
  readonly jobId: CodeJobId | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface NewCoupon {
  readonly id: CouponId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly code: string;
  readonly type: CouponType;
  readonly maxUses: number | null;
  readonly customerId: CustomerId | null;
  readonly discount: RuleSet | null;
  readonly expiresAt: Date | null;
  readonly jobId?: CodeJobId | null | undefined;
  readonly now: Date;
  readonly actorId: UserId | null;
}

/**
 * Builds a coupon, enforcing the type rules: `single` is one use, `customer_bound` names its customer,
 * `multi` has a use limit above one, `public` may be unlimited (the campaign's per-customer limit still
 * applies).
 */
export function createCoupon(input: NewCoupon): Result<CouponProps, DomainError> {
  const issues: string[] = [];
  if (!CUSTOM_CODE_PATTERN.test(input.code)) issues.push('code must be 4-32 letters, digits or dashes');
  if (!isOneOf(COUPON_TYPES, input.type)) issues.push('type is unknown');
  const maxUses = input.type === 'single' ? 1 : input.maxUses;
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_COUPON_USES)) {
    issues.push(`maxUses must be 1-${MAX_COUPON_USES}`);
  }
  if (input.type === 'multi' && (maxUses === null || maxUses < 2)) {
    issues.push('a multi-use coupon needs maxUses of at least 2');
  }
  if (input.type === 'customer_bound' && input.customerId === null) {
    issues.push('a customer-bound coupon needs a customer');
  }
  if (input.type !== 'customer_bound' && input.customerId !== null) {
    issues.push('only customer-bound coupons name a customer');
  }
  if (input.expiresAt !== null && input.expiresAt.getTime() <= input.now.getTime()) {
    issues.push('expiresAt must be in the future');
  }
  if (issues.length > 0) return err(RewardsErrors.CodeInvalid({ issues }));
  return ok({
    id: input.id,
    organizationId: input.organizationId,
    campaignId: input.campaignId,
    code: input.code,
    type: input.type,
    maxUses: input.type === 'customer_bound' ? (maxUses ?? 1) : maxUses,
    usedCount: 0,
    customerId: input.customerId,
    discount: input.discount,
    status: 'active',
    expiresAt: input.expiresAt,
    jobId: input.jobId ?? null,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
    createdBy: input.actorId,
  });
}

/** Business status changes: pause, resume, archive. Exhausted and expired are set by the system. */
export const COUPON_STATUS_CHANGES: Readonly<Record<CouponStatus, readonly CouponStatus[]>> = {
  active: ['paused', 'archived'],
  paused: ['active', 'archived'],
  exhausted: ['archived'],
  expired: ['archived'],
  archived: [],
};

export function changeCouponStatus(
  coupon: CouponProps,
  to: CouponStatus,
  now: Date,
): Result<CouponProps, DomainError> {
  if (!isOneOf(COUPON_STATUSES, to) || !COUPON_STATUS_CHANGES[coupon.status].includes(to)) {
    return err(RewardsErrors.CodeInvalid({ from: coupon.status, to }));
  }
  return ok({ ...coupon, status: to, updatedAt: now, version: coupon.version + 1 });
}

export function remainingUses(coupon: CouponProps, activeHolds: number): number | null {
  return coupon.maxUses === null ? null : Math.max(0, coupon.maxUses - coupon.usedCount - activeHolds);
}
