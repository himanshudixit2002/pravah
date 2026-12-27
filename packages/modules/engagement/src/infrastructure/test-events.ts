import {
  CustomerMerged,
  InvoiceIssued,
  InvoiceVoided,
  RewardGranted,
  RewardRevoked,
  type EventEnvelope,
  type EventPayload,
} from '@pravah/events';
import { type IdGenerator } from '@pravah/kernel';

/**
 * Builders for the events engagement consumes, shaped exactly like their producers emit them (the
 * catalog schemas validate every payload). Tests and demos publish them on the in-memory bus.
 */
export class EngagementEventFactory {
  constructor(
    private readonly ids: IdGenerator,
    private readonly organizationId: string,
    private readonly at: () => Date,
  ) {}

  private meta() {
    return {
      id: this.ids.next(),
      occurredAt: this.at(),
      organizationId: this.organizationId,
      correlationId: 'test',
    };
  }

  rewardGranted(
    overrides: Partial<EventPayload<'RewardGranted'>> & {
      readonly customerId: string;
      readonly campaignId: string;
    },
  ): EventEnvelope {
    return RewardGranted.create(
      {
        organizationId: this.organizationId,
        ruleId: 'rule-1',
        sourceType: 'invoice',
        sourceId: null,
        rewardType: 'draw_entries',
        voucherId: null,
        couponId: null,
        drawEntries: null,
        drawId: null,
        points: null,
        pointsMultiplierBasisPoints: null,
        instantWinPlayId: null,
        tierKey: null,
        traceId: this.ids.next(),
        ...overrides,
      },
      this.meta(),
    );
  }

  invoiceIssued(
    invoiceId: string,
    customerId: string | null,
    grandTotalMinor: number,
  ): EventEnvelope {
    const money = (amount: number) => ({ amount: String(amount), currency: 'INR' });
    return InvoiceIssued.create(
      {
        organizationId: this.organizationId,
        branchId: null,
        invoiceId,
        invoiceNumber: `INV/2026-27/${invoiceId.slice(-4)}`,
        customerId,
        issuedAt: this.at().toISOString(),
        dueAt: null,
        placeOfSupplyStateCode: '27',
        reverseCharge: false,
        currency: 'INR',
        subtotal: money(grandTotalMinor),
        discountTotal: money(0),
        taxTotal: money(0),
        roundOff: money(0),
        grandTotal: money(grandTotalMinor),
        taxBreakup: [],
        lines: [],
        fingerprint: `fp-${invoiceId}`,
      },
      this.meta(),
    );
  }

  invoiceVoided(invoiceId: string, customerId: string | null): EventEnvelope {
    return InvoiceVoided.create(
      {
        organizationId: this.organizationId,
        invoiceId,
        customerId,
        reason: 'entered twice',
        voidedAt: this.at().toISOString(),
        grandTotal: { amount: '0', currency: 'INR' },
      },
      this.meta(),
    );
  }

  customerMerged(survivorCustomerId: string, mergedCustomerIds: readonly string[]): EventEnvelope {
    return CustomerMerged.create(
      {
        organizationId: this.organizationId,
        survivorCustomerId,
        mergedCustomerIds: [...mergedCustomerIds],
      },
      this.meta(),
    );
  }

  rewardRevoked(
    campaignId: string,
    customerId: string,
    points: number,
    sourceInvoiceId: string | null,
  ): EventEnvelope {
    return RewardRevoked.create(
      {
        organizationId: this.organizationId,
        campaignId,
        customerId,
        grantId: this.ids.next(),
        rewardType: 'points',
        points,
        sourceInvoiceId,
        reason: 'refund',
        revokedAt: this.at().toISOString(),
      },
      this.meta(),
    );
  }
}
