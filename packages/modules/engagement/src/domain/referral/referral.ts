import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type InvoiceId, type ReferralCodeId, type ReferralId } from '../ids';
import { EventCollector, pendingEvent, type PendingEvent } from '../pending-event';
import { defineStateMachine } from '../state-machine';
import { type FraudFlag } from './fraud';

/** pending → qualified (first qualifying invoice) → rewarded (rewards granted) | rejected. */
export const REFERRAL_STATUSES = ['pending', 'qualified', 'rewarded', 'rejected'] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export type ReferralEvent = 'qualify' | 'reward' | 'reject';

export const referralStatusMachine = defineStateMachine<ReferralStatus, ReferralEvent>({
  pending: { qualify: 'qualified', reject: 'rejected' },
  qualified: { reward: 'rewarded', reject: 'rejected' },
  rewarded: {},
  rejected: {},
});

/** One customer's code with one business. */
export interface ReferralCodeProps {
  readonly id: ReferralCodeId;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly code: string;
  readonly linkSlug: string;
  /** Device of the referrer when the code was created: a referred device equal to it is self-referral. */
  readonly deviceId: string | null;
  readonly createdAt: Date;
}

export interface ReferralProps {
  readonly id: ReferralId;
  readonly organizationId: OrganizationId;
  readonly codeId: ReferralCodeId;
  readonly referrerCustomerId: CustomerId;
  readonly referredCustomerId: CustomerId;
  readonly status: ReferralStatus;
  readonly referredDeviceId: string | null;
  readonly qualifyingInvoiceId: InvoiceId | null;
  readonly fraudFlags: readonly FraudFlag[];
  readonly rejectReason: string | null;
  readonly createdAt: Date;
  readonly qualifiedAt: Date | null;
  readonly rewardedAt: Date | null;
  readonly updatedAt: Date;
}

export class Referral {
  private readonly events = new EventCollector();

  private constructor(private props: ReferralProps) {}

  /** A referral recorded when the code is applied: pending, or rejected at once when flagged. */
  static apply(input: {
    readonly id: ReferralId;
    readonly organizationId: OrganizationId;
    readonly code: ReferralCodeProps;
    readonly referredCustomerId: CustomerId;
    readonly referredDeviceId: string | null;
    readonly flags: readonly FraudFlag[];
    readonly now: Date;
  }): Referral {
    const rejected = input.flags.length > 0;
    return new Referral({
      id: input.id,
      organizationId: input.organizationId,
      codeId: input.code.id,
      referrerCustomerId: input.code.customerId,
      referredCustomerId: input.referredCustomerId,
      status: rejected ? 'rejected' : 'pending',
      referredDeviceId: input.referredDeviceId,
      qualifyingInvoiceId: null,
      fraudFlags: [...input.flags],
      rejectReason: rejected ? input.flags.join(',') : null,
      createdAt: input.now,
      qualifiedAt: null,
      rewardedAt: null,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: ReferralProps): Referral {
    return new Referral(props);
  }

  get id(): ReferralId {
    return this.props.id;
  }

  get status(): ReferralStatus {
    return this.props.status;
  }

  get referrerCustomerId(): CustomerId {
    return this.props.referrerCustomerId;
  }

  get referredCustomerId(): CustomerId {
    return this.props.referredCustomerId;
  }

  get referredDeviceId(): string | null {
    return this.props.referredDeviceId;
  }

  /** The referred customer's first qualifying invoice; emits `ReferralCompleted` so rewards can grant. */
  qualify(invoiceId: InvoiceId, now: Date): Result<void, DomainError> {
    const next = referralStatusMachine.transition(this.props.status, 'qualify');
    if (!next.ok) return next;
    this.props = {
      ...this.props,
      status: next.value,
      qualifyingInvoiceId: invoiceId,
      qualifiedAt: now,
      updatedAt: now,
    };
    this.events.record(
      pendingEvent('ReferralCompleted', {
        organizationId: this.props.organizationId,
        referralId: this.id,
        referrerCustomerId: this.props.referrerCustomerId,
        referredCustomerId: this.props.referredCustomerId,
        qualifyingInvoiceId: invoiceId,
      }),
    );
    return ok();
  }

  /** Rewards granted for this referral (a `RewardGranted` with source `referral`). */
  markRewarded(now: Date): Result<void, DomainError> {
    if (this.props.status === 'rewarded') return ok();
    const next = referralStatusMachine.transition(this.props.status, 'reward');
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, rewardedAt: now, updatedAt: now };
    return ok();
  }

  reject(flags: readonly FraudFlag[], reason: string, now: Date): Result<void, DomainError> {
    const next = referralStatusMachine.transition(this.props.status, 'reject');
    if (!next.ok) return next;
    if (reason.trim().length === 0) return err(EngagementErrors.ReferralBlocked());
    this.props = {
      ...this.props,
      status: next.value,
      fraudFlags: [...new Set([...this.props.fraudFlags, ...flags])],
      rejectReason: reason,
      updatedAt: now,
    };
    return ok();
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  snapshot(): ReferralProps {
    return { ...this.props, fraudFlags: [...this.props.fraudFlags] };
  }
}
