import {
  type CampaignDto,
  type CodeJobDto,
  type CouponDto,
  type ReviewClaimDto,
  type VoucherDto,
} from './contracts';

/** Test data only (imported by `*.test.ts(x)`): complete rewards DTOs with overridable fields. */
export const ORG_ID = '11111111-1111-4111-8111-111111111111';
export const CAMPAIGN_ID = '22222222-2222-4222-8222-222222222222';
export const CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';

export function campaignFixture(overrides: Partial<CampaignDto> = {}): CampaignDto {
  return {
    id: CAMPAIGN_ID,
    organizationId: ORG_ID,
    name: 'Diwali dhamaka',
    description: null,
    terms: 'One reward per bill.',
    jurisdiction: 'IN',
    templateKey: 'spend_get',
    status: 'draft',
    schedule: {
      startsAt: '2026-10-26T04:30:00.000Z',
      endsAt: '2026-11-15T18:29:00.000Z',
      timezone: 'Asia/Kolkata',
      activeDays: [],
      activeHours: null,
    },
    budget: { amount: '5000000', currency: 'INR' },
    spent: { amount: '1250000', currency: 'INR' },
    issuanceCap: null,
    issuedCount: 125,
    perCustomerLimit: null,
    perDayLimit: null,
    eligibility: { branchIds: [], productIds: [], categoryIds: [], segmentIds: [] },
    stacking: 'allow',
    priority: 0,
    rules: { v: 1, rules: [] },
    rulesVersion: 1,
    accountingTreatment: 'discount_allowed',
    onRefund: 'ignore',
    noPurchaseRoute: false,
    currency: 'INR',
    version: 3,
    activatedAt: null,
    endedAt: null,
    endedReason: null,
    createdAt: '2026-10-20T06:00:00.000Z',
    updatedAt: '2026-10-21T06:00:00.000Z',
    ...overrides,
  };
}

export function voucherFixture(overrides: Partial<VoucherDto> = {}): VoucherDto {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    organizationId: ORG_ID,
    campaignId: CAMPAIGN_ID,
    code: 'DIW-7KQ2-M9XP',
    codeType: 'customer_bound',
    status: 'issued',
    customerId: CUSTOMER_ID,
    value: { amount: '10000', currency: 'INR' },
    giftId: null,
    tierKey: null,
    issuedAt: '2026-10-25T06:00:00.000Z',
    claimedAt: null,
    redeemedAt: null,
    expiresAt: '2026-11-24T06:00:00.000Z',
    revokedAt: null,
    revokeReason: null,
    sourceInvoiceId: null,
    redeemedInvoiceId: null,
    redeemedBranchId: null,
    version: 1,
    createdAt: '2026-10-25T06:00:00.000Z',
    ...overrides,
  };
}

export function couponFixture(overrides: Partial<CouponDto> = {}): CouponDto {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    organizationId: ORG_ID,
    campaignId: CAMPAIGN_ID,
    code: 'FESTIVE10',
    type: 'public',
    maxUses: 500,
    usedCount: 120,
    customerId: null,
    hasOwnDiscount: false,
    status: 'active',
    expiresAt: null,
    version: 1,
    createdAt: '2026-10-20T06:00:00.000Z',
    ...overrides,
  };
}

export function codeJobFixture(overrides: Partial<CodeJobDto> = {}): CodeJobDto {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    campaignId: CAMPAIGN_ID,
    kind: 'voucher',
    count: 1000,
    generated: 0,
    status: 'queued',
    prefix: 'DIW',
    length: 10,
    fileId: null,
    error: null,
    createdAt: '2026-10-26T06:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

export function claimFixture(overrides: Partial<ReviewClaimDto> = {}): ReviewClaimDto {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    organizationId: ORG_ID,
    customerId: CUSTOMER_ID,
    campaignId: CAMPAIGN_ID,
    method: 'external_upload',
    invoiceId: null,
    invoiceNumber: 'INV-2041',
    invoiceAmount: { amount: '245000', currency: 'INR' },
    invoiceDate: '2026-10-24',
    fileIds: ['88888888-8888-4888-8888-888888888888'],
    status: 'under_review',
    decisionReason: null,
    submittedAt: '2026-10-25T09:00:00.000Z',
    decidedAt: null,
    version: 1,
    riskScore: 65,
    riskFactors: [
      {
        key: 'unverified_proof',
        points: 35,
        detail: { key: 'risk.unverified_proof', params: {}, text: 'The uploaded invoice is not matched to any sale' },
      },
      {
        key: 'customer_velocity_day',
        points: 30,
        detail: { key: 'risk.customer_velocity_day', params: { count: 7 }, text: 'Many claims from this customer today' },
      },
    ],
    reviewerId: null,
    ...overrides,
  };
}
