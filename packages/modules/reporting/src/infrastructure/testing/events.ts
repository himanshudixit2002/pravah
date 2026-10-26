import {
  CampaignActivated,
  CampaignEnded,
  ClaimApproved,
  ClaimSubmitted,
  CustomerCreated,
  DrawCompleted,
  DrawScheduled,
  OrganizationCreated,
  RewardGranted,
  SubscriptionChanged,
  UserRegistered,
  VoucherIssued,
  VoucherRedeemed,
} from '@pravah/events';
import { CommerceTestEvents, money, testUuid } from './commerce-events';

export { testUuid } from './commerce-events';

/** Every catalog event the reporting handlers consume, for one organization. */
export class TestEvents extends CommerceTestEvents {
  campaignActivated(campaignId: string, at = '2026-10-01T00:00:00.000Z') {
    return CampaignActivated.create(
      {
        organizationId: this.organizationId,
        campaignId,
        name: 'Diwali dhamaka',
        templateKey: 'festival',
        startsAt: at,
        endsAt: null,
      },
      this.meta(at),
    );
  }

  campaignEnded(campaignId: string, at = '2026-11-05T00:00:00.000Z') {
    return CampaignEnded.create(
      { organizationId: this.organizationId, campaignId, reason: 'schedule', endedAt: at },
      this.meta(at),
    );
  }

  voucherIssued(campaignId: string, customerId: string, at = '2026-10-10T06:30:00.000Z') {
    return VoucherIssued.create(
      {
        organizationId: this.organizationId,
        voucherId: testUuid('vo', this.sequence + 1),
        campaignId,
        customerId,
        tierKey: null,
        value: money(5_000),
        giftId: null,
        expiresAt: null,
        sourceInvoiceId: null,
      },
      this.meta(at),
    );
  }

  voucherRedeemed(
    campaignId: string,
    customerId: string,
    input: {
      branchId?: string | null;
      invoiceId?: string | null;
      value?: number;
      at?: string;
    } = {},
  ) {
    const at = input.at ?? '2026-10-12T06:30:00.000Z';
    return VoucherRedeemed.create(
      {
        organizationId: this.organizationId,
        voucherId: testUuid('vo', this.sequence + 1),
        campaignId,
        customerId,
        branchId: input.branchId === undefined ? testUuid('b0', 1) : input.branchId,
        invoiceId: input.invoiceId ?? null,
        value: money(input.value ?? 5_000),
        accountingTreatment: 'discount_allowed',
        redeemedAt: at,
      },
      this.meta(at),
    );
  }

  rewardGranted(
    campaignId: string,
    customerId: string,
    draw: { drawId: string; entries: number } | null = null,
  ) {
    const at = '2026-10-11T06:30:00.000Z';
    return RewardGranted.create(
      {
        organizationId: this.organizationId,
        campaignId,
        ruleId: 'rule-1',
        customerId,
        sourceType: 'invoice',
        sourceId: testUuid('d1', 1),
        rewardType: draw === null ? 'voucher' : 'draw_entries',
        voucherId: null,
        couponId: null,
        drawEntries: draw?.entries ?? null,
        drawId: draw?.drawId ?? null,
        points: null,
        pointsMultiplierBasisPoints: null,
        instantWinPlayId: null,
        tierKey: null,
        traceId: testUuid('tr', this.sequence + 1),
      },
      this.meta(at),
    );
  }

  claimSubmitted(
    claimId: string,
    campaignId: string | null,
    requiresReview: boolean,
    at = '2026-10-15T06:30:00.000Z',
  ) {
    return ClaimSubmitted.create(
      {
        organizationId: this.organizationId,
        claimId,
        customerId: testUuid('c0', 1),
        campaignId,
        method: 'external_upload',
        invoiceId: null,
        riskScore: 70,
        requiresReview,
        submittedAt: at,
      },
      this.meta(at),
    );
  }

  claimApproved(claimId: string, campaignId: string | null, at = '2026-10-16T06:30:00.000Z') {
    return ClaimApproved.create(
      {
        organizationId: this.organizationId,
        claimId,
        customerId: testUuid('c0', 1),
        campaignId,
        invoiceId: null,
        approvedBy: 'reviewer',
        approvedAt: at,
      },
      this.meta(at),
    );
  }

  drawScheduled(
    drawId: string,
    campaignId: string,
    scheduledAt: string,
    at = '2026-10-01T00:00:00.000Z',
  ) {
    return DrawScheduled.create(
      {
        organizationId: this.organizationId,
        drawId,
        campaignId,
        scheduledAt,
        seedCommitmentHash: 'abc',
        entryListHash: null,
      },
      this.meta(at),
    );
  }

  drawCompleted(
    drawId: string,
    campaignId: string,
    entryCount: number,
    winners: number,
    alternates = 0,
  ) {
    const at = '2026-11-01T12:05:00.000Z';
    const winner = (i: number, isAlternate: boolean) => ({
      winnerId: testUuid('w0', i),
      entryId: testUuid('en', i),
      customerId: testUuid('c0', i),
      prizeTierId: testUuid('pt', 1),
      prizeId: null,
      rank: i,
      isAlternate,
    });
    return DrawCompleted.create(
      {
        organizationId: this.organizationId,
        drawId,
        campaignId,
        completedAt: at,
        entryCount,
        winners: [
          ...Array.from({ length: winners }, (_, i) => winner(i + 1, false)),
          ...Array.from({ length: alternates }, (_, i) => winner(winners + i + 1, true)),
        ],
        verificationPath: '/draws/verify',
      },
      this.meta(at),
    );
  }

  subscriptionChanged(
    planCode: string,
    status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired',
    effectiveAt: string,
  ) {
    return SubscriptionChanged.create(
      {
        organizationId: this.organizationId,
        subscriptionId: testUuid('su', 1),
        fromPlanCode: null,
        toPlanCode: planCode,
        status,
        effectiveAt,
        trialEndsAt: null,
        reason: 'upgrade',
      },
      this.meta(effectiveAt),
    );
  }

  organizationCreated(at = '2026-10-20T06:30:00.000Z') {
    return OrganizationCreated.create(
      {
        organizationId: this.organizationId,
        name: 'Chai Point',
        slug: 'chai-point',
        planCode: 'starter',
        ownerUserId: testUuid('u0', 1),
        categoryKeys: [],
      },
      this.meta(at),
    );
  }

  userRegistered(at = '2026-10-20T06:30:00.000Z') {
    return UserRegistered.create(
      { userId: testUuid('u0', this.sequence + 1), email: null, phone: null, method: 'phone_otp' },
      { ...this.meta(at), organizationId: null },
    );
  }

  customerCreated(customerId: string, at: string) {
    return CustomerCreated.create(
      { organizationId: this.organizationId, customerId, source: 'pos' },
      this.meta(at),
    );
  }
}
