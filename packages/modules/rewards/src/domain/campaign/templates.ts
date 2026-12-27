import { type RuleSet } from '../rules/types';
import { type StackingMode } from '../types';

/**
 * The ten ready-made campaigns of SPEC "Campaign builder". Each is a rule set plus sensible defaults the
 * builder pre-fills; the business edits amounts, dates and gifts before publishing. Money is minor
 * units (₹1 = "100").
 */
export const TEMPLATE_KEYS = [
  'spend_get',
  'tiered_spend',
  'festival',
  'first_purchase',
  'nth_visit',
  'buy_x_get_y',
  'birthday',
  'win_back',
  'refer_a_friend',
  'draw_per_spend',
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export interface CampaignTemplate {
  readonly key: TemplateKey;
  readonly name: string;
  readonly description: string;
  readonly rules: RuleSet;
  readonly defaults: {
    readonly stacking: StackingMode;
    readonly priority: number;
    readonly perCustomerLimit: number | null;
    /** Suggested length of the campaign in days (null: open-ended). */
    readonly durationDays: number | null;
  };
}



const voucher = (value: string, extra: Record<string, unknown> = {}) => ({
  type: 'issue_voucher',
  value,
  validDays: 30,
  ...extra,
});

export const campaignTemplates: readonly CampaignTemplate[] = [
  {
    key: 'spend_get',
    name: 'Spend ₹X, get ₹Y',
    description: 'A voucher for every bill above a threshold.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: null, durationDays: 30 },
  },
  {
    key: 'tiered_spend',
    name: 'Tiered spend rewards',
    description: 'Bronze, Silver and Gold rewards by bill size (attach a gift to Gold in the builder).',
    rules: {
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
    defaults: { stacking: 'priority', priority: 10, perCustomerLimit: null, durationDays: 30 },
  },
  {
    key: 'festival',
    name: 'Festival campaign',
    description: 'A festive voucher plus a draw entry for every ₹500.',
    rules: {
      v: 1,
      rules: [
        {
          id: 'festive',
          name: 'Festive bonus',
          priority: 10,
          when: { all: [{ type: 'invoice_total', gte: '100000' }] },
          then: [voucher('15000', { tierKey: 'festive' }), { type: 'draw_entries', perAmount: '50000', maxEntries: 20 }],
        },
      ],
    },
    defaults: { stacking: 'exclusive', priority: 50, perCustomerLimit: null, durationDays: 10 },
  },
  {
    key: 'first_purchase',
    name: 'First-purchase welcome',
    description: 'Welcome new customers with a voucher on their first bill.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: 1, durationDays: null },
  },
  {
    key: 'nth_visit',
    name: 'Nth-visit reward',
    description: 'Reward every fifth visit.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: null, durationDays: null },
  },
  {
    key: 'buy_x_get_y',
    name: 'Buy X get Y',
    description: 'Buy two, get the cheapest one free (applied at checkout with a coupon).',
    rules: {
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
    defaults: { stacking: 'priority', priority: 0, perCustomerLimit: null, durationDays: 14 },
  },
  {
    key: 'birthday',
    name: 'Birthday reward',
    description: 'A voucher for purchases within a week of the customer’s birthday.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: 1, durationDays: 365 },
  },
  {
    key: 'win_back',
    name: 'Win back inactive customers',
    description: 'A comeback voucher for customers who have not bought in 60 days.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: 1, durationDays: 30 },
  },
  {
    key: 'refer_a_friend',
    name: 'Refer a friend',
    description: 'Vouchers for both people when a referral completes.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: null, durationDays: null },
  },
  {
    key: 'draw_per_spend',
    name: 'One draw entry per ₹X',
    description: 'One lucky-draw entry for every ₹500 spent.',
    rules: {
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
    defaults: { stacking: 'allow', priority: 0, perCustomerLimit: null, durationDays: 30 },
  },
];

export function findTemplate(key: string): CampaignTemplate | null {
  return campaignTemplates.find((t) => t.key === key) ?? null;
}
