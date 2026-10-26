import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import { requireReason } from './validation';

export const BUSINESS_STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const BUSINESS_EVENTS = ['activate', 'suspend', 'reactivate', 'close'] as const;
export type BusinessEvent = (typeof BUSINESS_EVENTS)[number];

/**
 * The organization lifecycle as the organizations context declares it (`organizationStatusMachine`);
 * the domain may not import that module, so the table is restated here and an application test
 * checks the two agree. Platform admins drive `suspend` and `reactivate`.
 */
export const businessStatusMachine = defineStateMachine<BusinessStatus, BusinessEvent>({
  onboarding: { activate: 'active', close: 'closed' },
  active: { suspend: 'suspended', close: 'closed' },
  suspended: { reactivate: 'active', close: 'closed' },
  closed: {},
});

/** Members of businesses in these states keep access (`app.is_member` mirrors the list). */
export const ACCESS_GRANTING_STATUSES: readonly BusinessStatus[] = ['onboarding', 'active'];

export function grantsMemberAccess(status: BusinessStatus): boolean {
  return ACCESS_GRANTING_STATUSES.includes(status);
}

/** One row of the admin business search: the organization plus the counts the list shows. */
export interface BusinessSummary {
  readonly id: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly legalName: string;
  readonly status: BusinessStatus;
  readonly planCode: string;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly gstin: string | null;
  readonly verifiedAt: Date | null;
  readonly ownerUserId: UserId;
  readonly ownerName: string | null;
  readonly ownerEmail: string | null;
  readonly ownerPhone: string | null;
  readonly memberCount: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface BusinessFilter {
  /** Matches display name, legal name or slug (case-insensitive), or an exact id / GSTIN. */
  readonly query?: string | undefined;
  readonly status?: BusinessStatus | undefined;
  readonly planCode?: string | undefined;
  readonly verified?: boolean | undefined;
  readonly businessType?: string | undefined;
}

/** What `GetBusinessDetail` adds to the summary, read in one round trip. */
export interface BusinessOverview {
  readonly business: BusinessSummary;
  readonly branchCount: number;
  readonly suspendedMemberCount: number;
  readonly pendingVerificationId: string | null;
  readonly openModerationCases: number;
  readonly openRiskSignals: number;
  readonly closureRequestedAt: Date | null;
  /** Reason given with the most recent suspension, while the business is suspended. */
  readonly suspensionReason: string | null;
}

export interface StatusChange {
  readonly organizationId: OrganizationId;
  readonly from: BusinessStatus;
  readonly to: BusinessStatus;
  readonly reason: string;
  readonly by: UserId;
  readonly at: Date;
  readonly event: PendingEvent<'OrganizationSuspended'> | PendingEvent<'OrganizationReactivated'>;
}

function change(
  business: Pick<BusinessSummary, 'id' | 'status'>,
  event: 'suspend' | 'reactivate',
  rawReason: string,
  by: UserId,
  at: Date,
): Result<Omit<StatusChange, 'event'>, DomainError> {
  if (business.status === 'closed') {
    return err(PlatformAdminErrors.BusinessClosed({ organizationId: business.id }));
  }
  const next = businessStatusMachine.transition(business.status, event);
  if (!next.ok) return next;
  const reason = requireReason(rawReason);
  if (!reason.ok) return reason;
  return ok({
    organizationId: business.id,
    from: business.status,
    to: next.value,
    reason: reason.value,
    by,
    at,
  });
}

/** `active -> suspended`; members lose access, the storefront disappears, `OrganizationSuspended`. */
export function planSuspension(
  business: Pick<BusinessSummary, 'id' | 'status'>,
  reason: string,
  by: UserId,
  at: Date,
): Result<StatusChange, DomainError> {
  const planned = change(business, 'suspend', reason, by, at);
  if (!planned.ok) return planned;
  return ok({
    ...planned.value,
    event: pendingEvent('OrganizationSuspended', {
      organizationId: business.id,
      reason: planned.value.reason,
      suspendedBy: by,
      suspendedAt: at.toISOString(),
    }),
  });
}

/** `suspended -> active` with the reason for lifting the suspension; `OrganizationReactivated`. */
export function planReactivation(
  business: Pick<BusinessSummary, 'id' | 'status'>,
  reason: string,
  by: UserId,
  at: Date,
): Result<StatusChange, DomainError> {
  const planned = change(business, 'reactivate', reason, by, at);
  if (!planned.ok) return planned;
  return ok({
    ...planned.value,
    event: pendingEvent('OrganizationReactivated', {
      organizationId: business.id,
      reactivatedBy: by,
      reactivatedAt: at.toISOString(),
    }),
  });
}
