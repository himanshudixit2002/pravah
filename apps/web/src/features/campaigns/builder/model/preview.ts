import { type MoneyJson } from '@pravah/kernel';
import { isGroup, type ActionBlock, type ConditionNode, type RulesModel } from './tree';

/**
 * What a customer would see for each rule, derived from the model as it is being edited: the reward
 * cards (voucher, coupon, draw ticket, points...) and a structured summary of when they apply. The
 * preview panel renders these with the design system's reward components; text comes from the
 * catalogs, so this module only shapes data.
 */
export type RewardPreview =
  | {
      readonly kind: 'voucher';
      readonly value: MoneyJson | null;
      readonly withGift: boolean;
      readonly tierKey: string | null;
      readonly validDays: number;
      readonly codePrefix: string | null;
    }
  | {
      readonly kind: 'percent_off';
      readonly basisPoints: number | null;
      readonly cap: MoneyJson | null;
      readonly scoped: boolean;
    }
  | { readonly kind: 'flat_off'; readonly amount: MoneyJson | null; readonly scoped: boolean }
  | { readonly kind: 'free_item'; readonly quantity: string }
  | {
      readonly kind: 'buy_x_get_y';
      readonly buy: number | null;
      readonly get: number | null;
      readonly discountBasisPoints: number;
    }
  | { readonly kind: 'free_delivery' }
  | {
      readonly kind: 'draw_entries';
      readonly entries: number | null;
      readonly perAmount: MoneyJson | null;
      readonly maxEntries: number | null;
    }
  | {
      readonly kind: 'points';
      readonly points: number | null;
      readonly perAmount: MoneyJson | null;
      readonly pointsPerStep: number;
      readonly maxPoints: number | null;
    }
  | { readonly kind: 'points_multiplier'; readonly basisPoints: number | null }
  | { readonly kind: 'instant_win'; readonly game: string; readonly plays: number }
  | { readonly kind: 'tier_upgrade'; readonly tierKey: string | null }
  | { readonly kind: 'custom'; readonly type: string };

export type ConditionSummary =
  | {
      readonly kind: 'leaf';
      readonly type: string;
      readonly params: Readonly<Record<string, unknown>>;
    }
  | {
      readonly kind: 'group';
      readonly combinator: 'all' | 'any';
      readonly items: readonly ConditionSummary[];
    }
  | { readonly kind: 'not'; readonly item: ConditionSummary | null };

export interface RulePreview {
  readonly ruleBlockId: string;
  readonly name: string;
  readonly when: ConditionSummary | null;
  readonly rewards: readonly RewardPreview[];
  /** True when a later rule is skipped once this one matches (tiers). */
  readonly stopProcessing: boolean;
}

export const DEFAULT_VOUCHER_VALID_DAYS = 30;
const FULL_DISCOUNT_BP = 10_000;

function money(value: unknown, currency: string): MoneyJson | null {
  return typeof value === 'string' && /^\d{1,12}$/.test(value) ? { amount: value, currency } : null;
}

function int(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function scoped(params: Readonly<Record<string, unknown>>): boolean {
  const lists = [params.productIds, params.categoryIds];
  return lists.some((list) => Array.isArray(list) && list.length > 0);
}

/** The preview of one action; unknown types become a neutral "custom reward" card. */
export function previewAction(action: ActionBlock, currency: string): RewardPreview {
  const p = action.params;
  switch (action.type) {
    case 'issue_voucher':
      return {
        kind: 'voucher',
        value: money(p.value, currency),
        withGift: text(p.giftId) !== null,
        tierKey: text(p.tierKey),
        validDays: int(p.validDays) ?? DEFAULT_VOUCHER_VALID_DAYS,
        codePrefix: text(p.codePrefix),
      };
    case 'percentage_discount':
      return {
        kind: 'percent_off',
        basisPoints: int(p.basisPoints),
        cap: money(p.maxDiscount, currency),
        scoped: scoped(p),
      };
    case 'flat_discount':
      return { kind: 'flat_off', amount: money(p.amount, currency), scoped: scoped(p) };
    case 'free_item':
      return { kind: 'free_item', quantity: text(p.quantity) ?? '1' };
    case 'buy_x_get_y':
      return {
        kind: 'buy_x_get_y',
        buy: int(p.buyQuantity),
        get: int(p.getQuantity),
        discountBasisPoints: int(p.discountBasisPoints) ?? FULL_DISCOUNT_BP,
      };
    case 'free_delivery':
      return { kind: 'free_delivery' };
    case 'draw_entries':
      return {
        kind: 'draw_entries',
        entries: int(p.entries),
        perAmount: money(p.perAmount, currency),
        maxEntries: int(p.maxEntries),
      };
    case 'grant_points':
      return {
        kind: 'points',
        points: int(p.points),
        perAmount: money(p.perAmount, currency),
        pointsPerStep: int(p.pointsPerStep) ?? 1,
        maxPoints: int(p.maxPoints),
      };
    case 'points_multiplier':
      return { kind: 'points_multiplier', basisPoints: int(p.basisPoints) };
    case 'instant_win_play':
      return { kind: 'instant_win', game: text(p.game) ?? 'scratch_card', plays: int(p.plays) ?? 1 };
    case 'tier_upgrade':
      return { kind: 'tier_upgrade', tierKey: text(p.tierKey) };
    default:
      return { kind: 'custom', type: action.type };
  }
}

export function summarizeCondition(node: ConditionNode | null): ConditionSummary | null {
  if (node === null) return null;
  if (isGroup(node)) {
    return {
      kind: 'group',
      combinator: node.kind,
      items: node.children
        .map(summarizeCondition)
        .filter((item): item is ConditionSummary => item !== null),
    };
  }
  if (node.kind === 'not') return { kind: 'not', item: summarizeCondition(node.child) };
  return { kind: 'leaf', type: node.type, params: node.params };
}

/** Every rule's preview, in canvas order. */
export function previewRules(model: RulesModel, currency: string): readonly RulePreview[] {
  return model.rules.map((rule) => ({
    ruleBlockId: rule.id,
    name: rule.name,
    when: summarizeCondition(rule.when),
    rewards: rule.then.map((action) => previewAction(action, currency)),
    stopProcessing: rule.stopProcessing,
  }));
}

/** The voucher card tier a preview shows (bronze/silver/gold styling) for a tier key. */
export function voucherTierOf(tierKey: string | null): 'bronze' | 'silver' | 'gold' {
  if (tierKey === 'bronze' || tierKey === 'silver') return tierKey;
  return 'gold';
}
