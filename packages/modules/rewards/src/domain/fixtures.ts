import { Money, asId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { Campaign, type CampaignProps } from './campaign/campaign';
import { NO_RESTRICTIONS, type CampaignSettings } from './campaign/settings';
import { defaultRegistries } from './rules/defaults';
import {
  type CustomerRuleFacts,
  type EvaluationContext,
  type Facts,
  type LineFact,
  type RuleSet,
} from './rules/types';
import { type CampaignId } from './types';

/**
 * Deterministic builders shared by this module's tests (domain, application and adapters). Not part of
 * the public API.
 */
export const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
export const OTHER_ORG = asId<'OrganizationId'>('22222222-2222-4222-8222-222222222222') as OrganizationId;
export const CUSTOMER = asId<'CustomerId'>('33333333-3333-4333-8333-333333333333') as CustomerId;
export const OTHER_CUSTOMER = asId<'CustomerId'>('44444444-4444-4444-8444-444444444444') as CustomerId;
export const BRANCH = '55555555-5555-4555-8555-555555555555';
export const OTHER_BRANCH = '66666666-6666-4666-8666-666666666666';
export const PRODUCT = '77777777-7777-4777-8777-777777777777';
export const OTHER_PRODUCT = '88888888-8888-4888-8888-888888888888';
export const CATEGORY = '99999999-9999-4999-8999-999999999999';
export const SEGMENT = 'aaaaaaaa-1111-4111-8111-111111111111';
export const GIFT = 'bbbbbbbb-1111-4111-8111-111111111111';
export const CAMPAIGN_ID = asId<'CampaignId'>('cccccccc-1111-4111-8111-111111111111') as CampaignId;
/** Wednesday 1 April 2026, 14:30 IST. */
export const NOW = new Date('2026-04-01T09:00:00.000Z');

/** The `path` of every `{ path, message }` issue in an error's details (validation errors). */
export function issuePaths(details: Readonly<Record<string, unknown>>): string[] {
  const issues = details.issues;
  if (!Array.isArray(issues)) return [];
  return issues.map((issue: unknown) =>
    typeof issue === 'object' && issue !== null && 'path' in issue && typeof issue.path === 'string'
      ? issue.path
      : '',
  );
}

export function inr(rupees: number | string): Money {
  return Money.fromMajor(rupees, 'INR');
}

export function line(overrides: Partial<LineFact> = {}): LineFact {
  return {
    productId: PRODUCT,
    variantId: null,
    categoryId: CATEGORY,
    quantityScaled: 1000n,
    total: inr(1000),
    ...overrides,
  };
}

export function customerFacts(overrides: Partial<CustomerRuleFacts> = {}): CustomerRuleFacts {
  return {
    customerId: CUSTOMER,
    segmentIds: [],
    segmentKeys: [],
    priorVisitCount: 3,
    priorSpend: inr(4000),
    lastPurchaseAt: new Date('2026-03-20T09:00:00.000Z'),
    birthday: null,
    ...overrides,
  };
}

export interface FactsOverrides {
  readonly total?: Money;
  readonly lines?: readonly LineFact[];
  readonly paymentMethods?: readonly string[];
  readonly branchId?: string | null;
  readonly occurredAt?: Date;
  readonly customer?: CustomerRuleFacts | null;
  readonly source?: Facts['source'];
}

/** A ₹1,000 purchase of one item at BRANCH, by CUSTOMER, paid by UPI, at NOW. */
export function facts(overrides: FactsOverrides = {}): Facts {
  const lines = overrides.lines ?? [line()];
  const total = overrides.total ?? lines.reduce((acc, l) => acc.add(l.total), Money.zero('INR'));
  return {
    source: overrides.source ?? { kind: 'invoice', referralRole: null },
    purchase: {
      total,
      lines,
      paymentMethods: overrides.paymentMethods ?? ['upi'],
      branchId: overrides.branchId === undefined ? BRANCH : overrides.branchId,
      occurredAt: overrides.occurredAt ?? NOW,
    },
    customer: overrides.customer === undefined ? customerFacts() : overrides.customer,
  };
}

export function context(overrides: Partial<EvaluationContext> = {}): EvaluationContext {
  return { now: NOW, timezone: 'Asia/Kolkata', currency: 'INR', stage: 'post_purchase', ...overrides };
}

/** One rule: bill total at least ₹500 → a ₹100 voucher. */
export const SIMPLE_RULES: RuleSet = {
  v: 1,
  rules: [
    {
      id: 'spend-500',
      name: 'Spend 500',
      priority: 10,
      when: { all: [{ type: 'invoice_total', gte: '50000' }] },
      then: [{ type: 'issue_voucher', value: '10000', validDays: 30 }],
    },
  ],
};

/** The SPEC's tiered example: Bronze; Silver + 2 entries; Gold + a gift. */
export const TIERED_RULES: RuleSet = {
  v: 1,
  rules: [
    {
      id: 'bronze',
      name: 'Bronze',
      priority: 10,
      when: { all: [{ type: 'invoice_total', gte: '50000', lt: '200000' }] },
      then: [{ type: 'issue_voucher', value: '10000', tierKey: 'bronze', validDays: 30 }],
    },
    {
      id: 'silver',
      name: 'Silver',
      priority: 20,
      when: { all: [{ type: 'invoice_total', gte: '200000', lt: '500000' }] },
      then: [
        { type: 'issue_voucher', value: '20000', tierKey: 'silver', validDays: 30 },
        { type: 'draw_entries', entries: 2 },
      ],
    },
    {
      id: 'gold',
      name: 'Gold',
      priority: 30,
      when: { all: [{ type: 'invoice_total', gte: '500000' }] },
      then: [{ type: 'issue_voucher', value: '50000', tierKey: 'gold', giftId: GIFT, validDays: 60 }],
    },
  ],
};

export function settings(overrides: Partial<CampaignSettings> = {}): CampaignSettings {
  return {
    name: 'Festive bonanza',
    description: 'Spend and win',
    terms: 'Valid on bills above ₹500. One voucher per bill.',
    jurisdiction: 'IN',
    templateKey: null,
    schedule: {
      startsAt: new Date('2026-03-01T00:00:00.000Z'),
      endsAt: new Date('2026-12-31T00:00:00.000Z'),
      timezone: 'Asia/Kolkata',
      activeDays: [],
      activeHours: null,
    },
    budget: null,
    issuanceCap: null,
    perCustomerLimit: null,
    perDayLimit: null,
    eligibility: NO_RESTRICTIONS,
    stacking: 'allow',
    priority: 0,
    rules: SIMPLE_RULES,
    accountingTreatment: 'discount_allowed',
    onRefund: 'ignore',
    noPurchaseRoute: false,
    ...overrides,
  };
}

/** A campaign snapshot in any status (default active), built through `Campaign.create`. */
export function campaignProps(
  overrides: Partial<CampaignSettings> = {},
  props: Partial<CampaignProps> = {},
): CampaignProps {
  const created = Campaign.create(
    {
      id: props.id ?? CAMPAIGN_ID,
      organizationId: props.organizationId ?? ORG,
      currency: 'INR',
      settings: settings(overrides),
      now: new Date('2026-02-01T00:00:00.000Z'),
      actorId: null,
    },
    defaultRegistries(),
  );
  if (!created.ok) throw new Error(`fixture campaign invalid: ${JSON.stringify(created.error.details)}`);
  return { ...created.value.snapshot(), status: 'active', ...props };
}
