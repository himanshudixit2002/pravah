import {
  buyXGetYAction,
  flatDiscountAction,
  freeDeliveryAction,
  freeItemAction,
  percentageDiscountAction,
} from './actions/checkout';
import {
  drawEntriesAction,
  grantPointsAction,
  instantWinPlayAction,
  issueVoucherAction,
  pointsMultiplierAction,
  tierUpgradeAction,
} from './actions/post-purchase';
import { dateRangeCondition, dayOfWeekCondition, timeOfDayCondition } from './conditions/calendar';
import {
  birthdayCondition,
  customerSegmentCondition,
  daysSinceLastPurchaseCondition,
  firstPurchaseCondition,
  lifetimeSpendCondition,
  referralCondition,
  visitCountCondition,
} from './conditions/customer';
import {
  branchCondition,
  invoiceTotalCondition,
  itemsPurchasedCondition,
  itemsTotalCondition,
  paymentMethodCondition,
} from './conditions/purchase';
import { ActionRegistry, ConditionRegistry, type RuleRegistries } from './registry';

/** The built-in condition types (SPEC "Condition facts"). */
export const BUILT_IN_CONDITION_TYPES = [
  'invoice_total',
  'items_purchased',
  'items_total',
  'payment_method',
  'branch',
  'day_of_week',
  'time_of_day',
  'date_range',
  'customer_segment',
  'visit_count',
  'lifetime_spend',
  'first_purchase',
  'days_since_last_purchase',
  'birthday',
  'referral',
] as const;

/** The built-in action types (SPEC "Actions"). */
export const BUILT_IN_ACTION_TYPES = [
  'percentage_discount',
  'flat_discount',
  'free_item',
  'buy_x_get_y',
  'free_delivery',
  'issue_voucher',
  'draw_entries',
  'grant_points',
  'points_multiplier',
  'instant_win_play',
  'tier_upgrade',
] as const;

/** Fresh registries with every built-in strategy; register more on the returned objects. */
export function createDefaultRegistries(): RuleRegistries {
  const conditions = new ConditionRegistry()
    .register('invoice_total', invoiceTotalCondition)
    .register('items_purchased', itemsPurchasedCondition)
    .register('items_total', itemsTotalCondition)
    .register('payment_method', paymentMethodCondition)
    .register('branch', branchCondition)
    .register('day_of_week', dayOfWeekCondition)
    .register('time_of_day', timeOfDayCondition)
    .register('date_range', dateRangeCondition)
    .register('customer_segment', customerSegmentCondition)
    .register('visit_count', visitCountCondition)
    .register('lifetime_spend', lifetimeSpendCondition)
    .register('first_purchase', firstPurchaseCondition)
    .register('days_since_last_purchase', daysSinceLastPurchaseCondition)
    .register('birthday', birthdayCondition)
    .register('referral', referralCondition);
  const actions = new ActionRegistry()
    .register('percentage_discount', percentageDiscountAction)
    .register('flat_discount', flatDiscountAction)
    .register('free_item', freeItemAction)
    .register('buy_x_get_y', buyXGetYAction)
    .register('free_delivery', freeDeliveryAction)
    .register('issue_voucher', issueVoucherAction)
    .register('draw_entries', drawEntriesAction)
    .register('grant_points', grantPointsAction)
    .register('points_multiplier', pointsMultiplierAction)
    .register('instant_win_play', instantWinPlayAction)
    .register('tier_upgrade', tierUpgradeAction);
  return { conditions, actions };
}

let shared: RuleRegistries | null = null;

/** Process-wide built-in registries (lazily created; treat as read-only). */
export function defaultRegistries(): RuleRegistries {
  shared ??= createDefaultRegistries();
  return shared;
}
