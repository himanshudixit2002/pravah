import { RULE_ID_PATTERN } from './catalog';
import {
  isGroup,
  type ActionBlock,
  type IdFactory,
  type LeafNode,
  type RuleBlock,
  type RulesModel,
} from './tree';

/**
 * The tiered spend helper: a business lists its tiers (Bronze from ₹500, Silver from ₹2,000, Gold
 * from ₹5,000) and the helper writes the rules the SPEC's tiered example describes: one rule per
 * tier on the bill total, the highest tier first, each higher tier stopping the lower ones so a bill
 * earns exactly one tier. `rulesToTiers` reads such rules back, so the helper can edit them again.
 */
export interface SpendTier {
  /** Tier key: also the rule id and the voucher's `tierKey` (`bronze`, `silver`, `gold`...). */
  readonly key: string;
  readonly name: string;
  /** Lowest bill total of the tier, minor units. */
  readonly minAmount: string;
  /** Voucher value in minor units; null for a gift-only or entries-only tier. */
  readonly voucherValue: string | null;
  readonly giftId: string | null;
  readonly drawEntries: number | null;
  readonly validDays: number;
}

export const TIER_ISSUE_CODES = [
  'name_required',
  'key_invalid',
  'key_duplicate',
  'amount_required',
  'amount_order',
  'value_invalid',
  'reward_missing',
  'entries_invalid',
  'days_invalid',
  'too_few',
] as const;
export type TierIssueCode = (typeof TIER_ISSUE_CODES)[number];

export interface TierIssue {
  /** Index in the list as entered; null for the list as a whole. */
  readonly index: number | null;
  readonly code: TierIssueCode;
}

const MONEY = /^\d{1,12}$/;
export const MAX_TIERS = 10;
export const MAX_VALID_DAYS = 3650;
export const MAX_DRAW_ENTRIES = 1000;

function positiveMoney(value: string | null): boolean {
  return value !== null && MONEY.test(value) && BigInt(value) > 0n;
}

/** Every problem with the entered tiers; an empty list means the rules can be generated. */
export function validateTiers(tiers: readonly SpendTier[]): readonly TierIssue[] {
  const issues: TierIssue[] = [];
  if (tiers.length < 2 || tiers.length > MAX_TIERS) issues.push({ index: null, code: 'too_few' });
  const keys = new Set<string>();
  tiers.forEach((tier, index) => {
    if (tier.name.trim().length === 0) issues.push({ index, code: 'name_required' });
    if (!RULE_ID_PATTERN.test(tier.key)) issues.push({ index, code: 'key_invalid' });
    else if (keys.has(tier.key)) issues.push({ index, code: 'key_duplicate' });
    keys.add(tier.key);
    if (!positiveMoney(tier.minAmount)) issues.push({ index, code: 'amount_required' });
    const previous = tiers[index - 1];
    if (
      previous &&
      positiveMoney(previous.minAmount) &&
      positiveMoney(tier.minAmount) &&
      BigInt(tier.minAmount) <= BigInt(previous.minAmount)
    ) {
      issues.push({ index, code: 'amount_order' });
    }
    if (tier.voucherValue !== null && !positiveMoney(tier.voucherValue)) {
      issues.push({ index, code: 'value_invalid' });
    }
    if (
      tier.drawEntries !== null &&
      (!Number.isInteger(tier.drawEntries) ||
        tier.drawEntries < 1 ||
        tier.drawEntries > MAX_DRAW_ENTRIES)
    ) {
      issues.push({ index, code: 'entries_invalid' });
    }
    if (tier.voucherValue === null && tier.giftId === null && tier.drawEntries === null) {
      issues.push({ index, code: 'reward_missing' });
    }
    if (!Number.isInteger(tier.validDays) || tier.validDays < 1 || tier.validDays > MAX_VALID_DAYS) {
      issues.push({ index, code: 'days_invalid' });
    }
  });
  return issues;
}

function tierActions(tier: SpendTier, newId: IdFactory): readonly ActionBlock[] {
  const actions: ActionBlock[] = [];
  if (tier.voucherValue !== null || tier.giftId !== null) {
    actions.push({
      id: newId(),
      type: 'issue_voucher',
      params: {
        ...(tier.voucherValue === null ? {} : { value: tier.voucherValue }),
        ...(tier.giftId === null ? {} : { giftId: tier.giftId }),
        validDays: tier.validDays,
        tierKey: tier.key,
      },
    });
  }
  if (tier.drawEntries !== null) {
    actions.push({ id: newId(), type: 'draw_entries', params: { entries: tier.drawEntries } });
  }
  return actions;
}

/**
 * The rules for a valid tier list (entered lowest first): highest tier first with the highest
 * priority, `[min, next min)` ranges, and `stopProcessing` on every tier above the lowest.
 */
export function tiersToRules(tiers: readonly SpendTier[], newId: IdFactory): readonly RuleBlock[] {
  return tiers
    .map((tier, index) => {
      const next = tiers[index + 1];
      const total: LeafNode = {
        id: newId(),
        kind: 'leaf',
        type: 'invoice_total',
        params: next ? { gte: tier.minAmount, lt: next.minAmount } : { gte: tier.minAmount },
      };
      return {
        id: newId(),
        ruleId: tier.key,
        name: tier.name,
        priority: (index + 1) * 10,
        stopProcessing: index > 0,
        when: { id: newId(), kind: 'all' as const, children: [total] },
        then: tierActions(tier, newId),
      };
    })
    .reverse();
}

function stringParam(params: Readonly<Record<string, unknown>>, name: string): string | null {
  const value = params[name];
  return typeof value === 'string' ? value : null;
}

/**
 * Reads tiered rules back into tiers (lowest first), or null when the rules are not a plain tier
 * ladder the helper could have written (other conditions, other actions, gaps between tiers).
 */
export function rulesToTiers(model: RulesModel): readonly SpendTier[] | null {
  if (model.rules.length < 2) return null;
  const tiers: (SpendTier & { readonly lt: string | null })[] = [];
  for (const rule of model.rules) {
    const when = rule.when;
    if (!when || !isGroup(when) || when.kind !== 'all' || when.children.length !== 1) return null;
    const [leaf] = when.children;
    if (!leaf || leaf.kind !== 'leaf' || leaf.type !== 'invoice_total') return null;
    const gte = stringParam(leaf.params, 'gte');
    const lt = stringParam(leaf.params, 'lt');
    if (gte === null || Object.keys(leaf.params).some((key) => key !== 'gte' && key !== 'lt')) {
      return null;
    }
    let voucherValue: string | null = null;
    let giftId: string | null = null;
    let validDays = 30;
    let drawEntries: number | null = null;
    for (const action of rule.then) {
      if (action.type === 'issue_voucher') {
        voucherValue = stringParam(action.params, 'value');
        giftId = stringParam(action.params, 'giftId');
        const days = action.params.validDays;
        validDays = typeof days === 'number' ? days : 30;
        const tierKey = stringParam(action.params, 'tierKey');
        if (tierKey !== null && tierKey !== rule.ruleId) return null;
      } else if (action.type === 'draw_entries') {
        const entries = action.params.entries;
        if (typeof entries !== 'number') return null;
        drawEntries = entries;
      } else {
        return null;
      }
    }
    tiers.push({ key: rule.ruleId, name: rule.name, minAmount: gte, voucherValue, giftId, drawEntries, validDays, lt });
  }
  tiers.sort((a, b) => (BigInt(a.minAmount) < BigInt(b.minAmount) ? -1 : 1));
  for (let i = 0; i < tiers.length; i += 1) {
    const tier = tiers[i];
    const next = tiers[i + 1];
    if (!tier) return null;
    if (next ? tier.lt !== next.minAmount : tier.lt !== null) return null;
  }
  return tiers.map((tier) => ({
    key: tier.key,
    name: tier.name,
    minAmount: tier.minAmount,
    voucherValue: tier.voucherValue,
    giftId: tier.giftId,
    drawEntries: tier.drawEntries,
    validDays: tier.validDays,
  }));
}

/** Display names of the starter ladder, from the catalogs (they become the rule names). */
export interface StarterTierNames {
  readonly bronze: string;
  readonly silver: string;
  readonly gold: string;
}

/** The starting ladder the helper offers: the SPEC's Bronze / Silver / Gold example. */
export function starterTiers(names: StarterTierNames): readonly SpendTier[] {
  return [
    {
      key: 'bronze',
      name: names.bronze,
      minAmount: '50000',
      voucherValue: '10000',
      giftId: null,
      drawEntries: null,
      validDays: 30,
    },
    {
      key: 'silver',
      name: names.silver,
      minAmount: '200000',
      voucherValue: '20000',
      giftId: null,
      drawEntries: 2,
      validDays: 30,
    },
    {
      key: 'gold',
      name: names.gold,
      minAmount: '500000',
      voucherValue: '50000',
      giftId: null,
      drawEntries: null,
      validDays: 30,
    },
  ];
}
