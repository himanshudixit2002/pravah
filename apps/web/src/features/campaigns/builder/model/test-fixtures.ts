import { type ActionEntry, type BuilderCatalog, type ConditionEntry, type ParamSpec } from './catalog';

/**
 * Test data only (imported by `*.test.ts(x)`): the built-in DSL v1 catalog and the ten campaign
 * templates exactly as the rewards domain registers them, so the builder's logic is exercised on
 * the real vocabulary. Production builds the catalog from the module's registries on the server.
 */
const optionalMoney = { kind: 'money', optional: true } as const;
const MONEY_RANGE: ParamSpec = { gte: optionalMoney, gt: optionalMoney, lte: optionalMoney, lt: optionalMoney };
const ITEM_FILTER: ParamSpec = {
  productIds: { kind: 'uuids', min: 1, max: 200, optional: true },
  categoryIds: { kind: 'uuids', min: 1, max: 200, optional: true },
};

function intRange(min: number, max: number): ParamSpec {
  const bound = { kind: 'int', min, max, optional: true } as const;
  return { gte: bound, gt: bound, lte: bound, lt: bound };
}

const TIER_KEY = '^[a-z0-9][a-z0-9_-]{0,39}$';
const PAYMENT_METHODS = ['cash', 'upi', 'card', 'netbanking', 'wallet', 'bank_transfer', 'cheque', 'credit', 'other'];

const conditions: readonly ConditionEntry[] = [
  { type: 'birthday', params: { withinDays: { kind: 'int', min: 0, max: 31, optional: true } } },
  { type: 'branch', params: { branchIds: { kind: 'uuids', min: 1, max: 100 } } },
  { type: 'customer_segment', params: { segmentIds: { kind: 'uuids', min: 1, max: 50 } } },
  { type: 'date_range', params: { from: { kind: 'date' }, to: { kind: 'date' } } },
  { type: 'day_of_week', params: { days: { kind: 'ints', min: 1, max: 7, minItems: 1, maxItems: 7 } } },
  {
    type: 'days_since_last_purchase',
    params: { ...intRange(0, 3650), includeNewCustomers: { kind: 'bool', optional: true } },
  },
  { type: 'first_purchase', params: { value: { kind: 'bool', optional: true } } },
  { type: 'invoice_total', params: MONEY_RANGE },
  {
    type: 'items_purchased',
    params: {
      ...ITEM_FILTER,
      minQuantity: { kind: 'quantity', optional: true },
      match: { kind: 'enum', values: ['any', 'all'], optional: true },
    },
  },
  { type: 'items_total', params: { ...ITEM_FILTER, ...MONEY_RANGE } },
  { type: 'lifetime_spend', params: MONEY_RANGE },
  {
    type: 'payment_method',
    params: { methods: { kind: 'enums', values: PAYMENT_METHODS, min: 1, max: PAYMENT_METHODS.length } },
  },
  { type: 'referral', params: { role: { kind: 'enum', values: ['referrer', 'referred', 'any'], optional: true } } },
  { type: 'time_of_day', params: { from: { kind: 'time' }, to: { kind: 'time' } } },
  {
    type: 'visit_count',
    params: { ...intRange(1, 100_000), every: { kind: 'int', min: 2, max: 1000, optional: true } },
  },
];

const actions: readonly ActionEntry[] = [
  {
    type: 'buy_x_get_y',
    stage: 'checkout',
    features: ['coupons'],
    params: {
      buyQuantity: { kind: 'int', min: 1, max: 100 },
      getQuantity: { kind: 'int', min: 1, max: 100 },
      discountBasisPoints: { kind: 'int', min: 1, max: 10_000, optional: true },
      maxApplications: { kind: 'int', min: 1, max: 1000, optional: true },
      ...ITEM_FILTER,
    },
  },
  {
    type: 'draw_entries',
    stage: 'post_purchase',
    features: ['lucky_draws'],
    params: {
      entries: { kind: 'int', min: 1, max: 1000, optional: true },
      perAmount: optionalMoney,
      maxEntries: { kind: 'int', min: 1, max: 10_000, optional: true },
      drawId: { kind: 'uuid', optional: true },
    },
  },
  {
    type: 'flat_discount',
    stage: 'checkout',
    features: ['coupons'],
    params: { amount: { kind: 'money' }, ...ITEM_FILTER },
  },
  { type: 'free_delivery', stage: 'checkout', features: ['coupons'], params: {} },
  {
    type: 'free_item',
    stage: 'checkout',
    features: ['coupons'],
    params: { productId: { kind: 'uuid' }, quantity: { kind: 'quantity', optional: true } },
  },
  {
    type: 'grant_points',
    stage: 'post_purchase',
    features: ['loyalty'],
    params: {
      points: { kind: 'int', min: 1, max: 1_000_000, optional: true },
      perAmount: optionalMoney,
      pointsPerStep: { kind: 'int', min: 1, max: 10_000, optional: true },
      maxPoints: { kind: 'int', min: 1, max: 10_000_000, optional: true },
    },
  },
  {
    type: 'instant_win_play',
    stage: 'post_purchase',
    features: ['instant_win'],
    params: {
      game: { kind: 'enum', values: ['scratch_card', 'spin_wheel'] },
      plays: { kind: 'int', min: 1, max: 10, optional: true },
    },
  },
  {
    type: 'issue_voucher',
    stage: 'post_purchase',
    features: ['vouchers'],
    params: {
      value: optionalMoney,
      giftId: { kind: 'uuid', optional: true },
      tierKey: { kind: 'text', pattern: TIER_KEY, minLength: 1, maxLength: 40, optional: true },
      validDays: { kind: 'int', min: 1, max: 3650, optional: true },
      codePrefix: { kind: 'text', pattern: '^[A-Z0-9]{1,12}$', minLength: 1, maxLength: 12, optional: true },
      codeLength: { kind: 'int', min: 8, max: 24, optional: true },
    },
  },
  {
    type: 'percentage_discount',
    stage: 'checkout',
    features: ['coupons'],
    params: {
      basisPoints: { kind: 'int', min: 1, max: 10_000 },
      maxDiscount: optionalMoney,
      ...ITEM_FILTER,
    },
  },
  {
    type: 'points_multiplier',
    stage: 'post_purchase',
    features: ['loyalty'],
    params: { basisPoints: { kind: 'int', min: 10_001, max: 100_000 } },
  },
  {
    type: 'tier_upgrade',
    stage: 'post_purchase',
    features: ['loyalty'],
    params: { tierKey: { kind: 'text', pattern: TIER_KEY, minLength: 1, maxLength: 40 } },
  },
];

export const TEST_CATALOG: BuilderCatalog = {
  dslVersion: 1,
  conditions,
  actions,
  limits: {
    maxRules: 50,
    maxActionsPerRule: 10,
    maxGroupSize: 20,
    maxDepth: 6,
    maxLeavesPerRule: 40,
    minPriority: -1000,
    maxPriority: 1000,
    maxNameLength: 80,
  },
};

const voucher = (value: string, extra: Record<string, unknown> = {}) => ({
  type: 'issue_voucher',
  value,
  validDays: 30,
  ...extra,
});

/** The ten templates' rule sets (`campaignTemplates` in the rewards domain). */
export const TEMPLATE_RULES: Readonly<Record<string, unknown>> = {
  spend_get: {
    v: 1,
    rules: [
      {
        id: 'spend',
        name: 'Spend ₹1,000 get ₹100',
        priority: 10,
        when: { all: [{ type: 'invoice_total', gte: '100000' }] },
        then: [voucher('10000')],
      },
    ],
  },
  tiered_spend: {
    v: 1,
    rules: [
      {
        id: 'gold',
        name: 'Gold: ₹5,000 and above',
        priority: 30,
        when: { all: [{ type: 'invoice_total', gte: '500000' }] },
        then: [voucher('50000', { tierKey: 'gold' })],
        stopProcessing: true,
      },
      {
        id: 'silver',
        name: 'Silver: ₹2,000 to ₹4,999',
        priority: 20,
        when: { all: [{ type: 'invoice_total', gte: '200000', lt: '500000' }] },
        then: [voucher('20000', { tierKey: 'silver' }), { type: 'draw_entries', entries: 2 }],
        stopProcessing: true,
      },
      {
        id: 'bronze',
        name: 'Bronze: ₹500 to ₹1,999',
        priority: 10,
        when: { all: [{ type: 'invoice_total', gte: '50000', lt: '200000' }] },
        then: [voucher('10000', { tierKey: 'bronze' })],
      },
    ],
  },
  festival: {
    v: 1,
    rules: [
      {
        id: 'festive',
        name: 'Festive bonus',
        priority: 10,
        when: { all: [{ type: 'invoice_total', gte: '100000' }] },
        then: [
          voucher('15000', { tierKey: 'festive' }),
          { type: 'draw_entries', perAmount: '50000', maxEntries: 20 },
        ],
      },
    ],
  },
  first_purchase: {
    v: 1,
    rules: [
      {
        id: 'welcome',
        name: 'Welcome voucher',
        priority: 10,
        when: { all: [{ type: 'first_purchase' }] },
        then: [voucher('10000', { tierKey: 'welcome' })],
      },
    ],
  },
  nth_visit: {
    v: 1,
    rules: [
      {
        id: 'every-5th',
        name: 'Every 5th visit',
        priority: 10,
        when: { all: [{ type: 'visit_count', every: 5 }] },
        then: [voucher('10000')],
      },
    ],
  },
  buy_x_get_y: {
    v: 1,
    rules: [
      {
        id: 'b2g1',
        name: 'Buy 2 get 1 free',
        priority: 10,
        when: { all: [{ type: 'invoice_total', gte: '1' }] },
        then: [{ type: 'buy_x_get_y', buyQuantity: 2, getQuantity: 1 }],
      },
    ],
  },
  birthday: {
    v: 1,
    rules: [
      {
        id: 'birthday',
        name: 'Birthday treat',
        priority: 10,
        when: { all: [{ type: 'birthday', withinDays: 7 }] },
        then: [voucher('20000', { tierKey: 'birthday' })],
      },
    ],
  },
  win_back: {
    v: 1,
    rules: [
      {
        id: 'comeback',
        name: 'Welcome back',
        priority: 10,
        when: { all: [{ type: 'days_since_last_purchase', gte: 60 }] },
        then: [voucher('15000', { tierKey: 'comeback' })],
      },
    ],
  },
  refer_a_friend: {
    v: 1,
    rules: [
      {
        id: 'referrer',
        name: 'Thanks for referring',
        priority: 10,
        when: { all: [{ type: 'referral', role: 'referrer' }] },
        then: [voucher('10000', { tierKey: 'referrer' })],
      },
      {
        id: 'referred',
        name: 'Welcome, friend',
        priority: 10,
        when: { all: [{ type: 'referral', role: 'referred' }] },
        then: [voucher('10000', { tierKey: 'referred' })],
      },
    ],
  },
  draw_per_spend: {
    v: 1,
    rules: [
      {
        id: 'entries',
        name: 'Entry per ₹500',
        priority: 10,
        when: { all: [{ type: 'invoice_total', gte: '50000' }] },
        then: [{ type: 'draw_entries', perAmount: '50000', maxEntries: 50 }],
      },
    ],
  },
};
