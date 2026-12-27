import {
  EventCatalog,
  type EventDefinition,
  type EventEnvelope,
  type EventPublisher,
} from '@pravah/events';
import { type Clock, type IdGenerator, type Money } from '@pravah/kernel';
import { type z } from 'zod';
import { type TraceRecord } from '../../domain/campaign/award';
import { type CampaignProps } from '../../domain/campaign/campaign';
import { type ClaimProps } from '../../domain/claim';
import { type CodeJobProps } from '../../domain/code-job';
import { type CodeGenerator } from '../../domain/codes';
import { type CouponProps } from '../../domain/coupon';
import { type ImportedSaleProps } from '../../domain/imported-sale';
import { type PendingEvent } from '../../domain/pending-event';
import { type GrantRecord, type RedemptionResult, type WriteMeta } from '../../domain/ports';
import { type PurchaseRecord } from '../../domain/purchase';
import { type ReservationProps } from '../../domain/reservation';
import { type VoucherProps, type VoucherTransition } from '../../domain/voucher';

export interface CouponRedemptionRow {
  readonly couponId: string;
  readonly organizationId: string;
  readonly campaignId: string;
  readonly invoiceId: string;
  readonly customerId: string | null;
  readonly branchId: string | null;
  readonly discount: Money;
  readonly reservationId: string | null;
  readonly at: Date;
}

export interface BusinessInfo {
  readonly name: string;
  readonly slug: string | null;
}

/**
 * The in-memory database behind the in-memory adapters. Each adapter method mutates it synchronously
 * (no await between the checks and the writes), which gives the same all-or-nothing behaviour as the
 * SQL functions' transactions and row locks; events are published after the state change, as the
 * outbox would deliver them after commit.
 */
export class InMemoryRewardsStore {
  readonly campaigns = new Map<string, CampaignProps>();
  readonly vouchers = new Map<string, VoucherProps>();
  readonly voucherTransitions: VoucherTransition[] = [];
  readonly coupons = new Map<string, CouponProps>();
  readonly couponRedemptions: CouponRedemptionRow[] = [];
  readonly reservations = new Map<string, ReservationProps>();
  readonly grants: GrantRecord[] = [];
  readonly traces = new Map<string, TraceRecord>();
  /** `${campaignId}:${customerId}` → awards. */
  readonly customerCounters = new Map<string, number>();
  /** `${campaignId}:${YYYY-MM-DD}` → awards that day. */
  readonly dayCounters = new Map<string, number>();
  readonly claims = new Map<string, ClaimProps>();
  readonly importedSales = new Map<string, ImportedSaleProps>();
  readonly codeJobs = new Map<string, CodeJobProps>();
  /** invoiceId → purchase. */
  readonly purchases = new Map<string, PurchaseRecord>();
  /** `${scope}:${key}:${bucketStartMs}` → hits. */
  readonly velocity = new Map<string, number>();
  /** `${organizationId}:rewards.redeem:${idempotencyKey}` → the first redemption's result. */
  readonly redemptionReplies = new Map<string, RedemptionResult>();
  /** Business names for the wallet (organizations owns them; tests seed them). */
  readonly businesses = new Map<string, BusinessInfo>();
  /** customerId → linked userId (customers owns links; tests seed them). */
  readonly customerUsers = new Map<string, string>();

  constructor(
    readonly publisher: EventPublisher,
    readonly ids: IdGenerator,
    readonly clock: Clock,
    readonly codes: CodeGenerator,
  ) {}

  /** True when the code exists as a voucher or a coupon of the organization. */
  codeTaken(organizationId: string, code: string): boolean {
    for (const v of this.vouchers.values()) if (v.organizationId === organizationId && v.code === code) return true;
    for (const c of this.coupons.values()) if (c.organizationId === organizationId && c.code === code) return true;
    return false;
  }

  /** Stamps id, time, tenant, actor and correlation onto pending events and publishes them. */
  async emit(events: readonly (PendingEvent | null)[], meta: WriteMeta, organizationId: string): Promise<void> {
    const envelopes: EventEnvelope[] = [];
    for (const event of events) {
      if (event === null) continue;
      const definition = EventCatalog[event.name] as EventDefinition<string, z.ZodType>;
      envelopes.push(
        definition.create(event.payload, {
          id: this.ids.next(),
          occurredAt: meta.at,
          organizationId,
          actorId: meta.actorId,
          correlationId: meta.correlationId,
        }),
      );
    }
    if (envelopes.length > 0) await this.publisher.publish(envelopes);
  }
}
