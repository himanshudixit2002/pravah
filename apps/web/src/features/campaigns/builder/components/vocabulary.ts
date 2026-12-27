import {
  Award,
  Building,
  CalendarDays,
  CalendarRange,
  Clock,
  Cake,
  CreditCard,
  Gift,
  Package,
  PackageCheck,
  Percent,
  Receipt,
  Repeat,
  Share2,
  ShoppingBag,
  Sparkles,
  Star,
  Ticket,
  TrendingUp,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

/**
 * What the builder UI knows beyond the catalog: icons, palette groups, which entity a UUID
 * parameter refers to and how numbers are shown. Types and parameters this build does not know
 * (a strategy registered later) still work: they get a neutral icon, the "custom" palette group
 * and generic fields named after the parameter.
 */
export const KNOWN_CONDITION_TYPES = [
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
export type KnownConditionType = (typeof KNOWN_CONDITION_TYPES)[number];

export const KNOWN_ACTION_TYPES = [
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
export type KnownActionType = (typeof KNOWN_ACTION_TYPES)[number];

export const KNOWN_PARAMS = [
  'gte',
  'gt',
  'lte',
  'lt',
  'productIds',
  'categoryIds',
  'minQuantity',
  'match',
  'methods',
  'branchIds',
  'days',
  'from',
  'to',
  'segmentIds',
  'every',
  'value',
  'includeNewCustomers',
  'withinDays',
  'role',
  'basisPoints',
  'maxDiscount',
  'amount',
  'productId',
  'quantity',
  'buyQuantity',
  'getQuantity',
  'discountBasisPoints',
  'maxApplications',
  'giftId',
  'tierKey',
  'validDays',
  'codePrefix',
  'codeLength',
  'entries',
  'perAmount',
  'maxEntries',
  'drawId',
  'points',
  'pointsPerStep',
  'maxPoints',
  'game',
  'plays',
] as const;
export type KnownParam = (typeof KNOWN_PARAMS)[number];

/** Enum parameters whose values have catalog labels. */
export const KNOWN_ENUMS = {
  methods: [
    'cash',
    'upi',
    'card',
    'netbanking',
    'wallet',
    'bank_transfer',
    'cheque',
    'credit',
    'other',
  ],
  match: ['any', 'all'],
  role: ['referrer', 'referred', 'any'],
  game: ['scratch_card', 'spin_wheel'],
} as const;
export type KnownEnumParam = keyof typeof KNOWN_ENUMS;

export function isKnownConditionType(type: string): type is KnownConditionType {
  return (KNOWN_CONDITION_TYPES as readonly string[]).includes(type);
}

export function isKnownActionType(type: string): type is KnownActionType {
  return (KNOWN_ACTION_TYPES as readonly string[]).includes(type);
}

export function isKnownParam(name: string): name is KnownParam {
  return (KNOWN_PARAMS as readonly string[]).includes(name);
}

export function isKnownEnumParam(name: string): name is KnownEnumParam {
  return name in KNOWN_ENUMS;
}

export function knownEnumValue<P extends KnownEnumParam>(
  param: P,
  value: string,
): value is (typeof KNOWN_ENUMS)[P][number] {
  return (KNOWN_ENUMS[param] as readonly string[]).includes(value);
}

export const CONDITION_GROUPS = ['purchase', 'customer', 'calendar', 'custom'] as const;
export type ConditionGroup = (typeof CONDITION_GROUPS)[number];

export const ACTION_GROUPS = ['checkout', 'rewards', 'loyalty', 'custom'] as const;
export type ActionGroup = (typeof ACTION_GROUPS)[number];

const CONDITION_META: Readonly<Record<KnownConditionType, { group: ConditionGroup; icon: LucideIcon }>> = {
  invoice_total: { group: 'purchase', icon: Receipt },
  items_purchased: { group: 'purchase', icon: ShoppingBag },
  items_total: { group: 'purchase', icon: Package },
  payment_method: { group: 'purchase', icon: CreditCard },
  branch: { group: 'purchase', icon: Building },
  day_of_week: { group: 'calendar', icon: CalendarDays },
  time_of_day: { group: 'calendar', icon: Clock },
  date_range: { group: 'calendar', icon: CalendarRange },
  customer_segment: { group: 'customer', icon: Users },
  visit_count: { group: 'customer', icon: Repeat },
  lifetime_spend: { group: 'customer', icon: Wallet },
  first_purchase: { group: 'customer', icon: UserPlus },
  days_since_last_purchase: { group: 'customer', icon: UserCheck },
  birthday: { group: 'customer', icon: Cake },
  referral: { group: 'customer', icon: Share2 },
};

const ACTION_META: Readonly<Record<KnownActionType, { group: ActionGroup; icon: LucideIcon }>> = {
  percentage_discount: { group: 'checkout', icon: Percent },
  flat_discount: { group: 'checkout', icon: Wallet },
  free_item: { group: 'checkout', icon: PackageCheck },
  buy_x_get_y: { group: 'checkout', icon: ShoppingBag },
  free_delivery: { group: 'checkout', icon: Truck },
  issue_voucher: { group: 'rewards', icon: Ticket },
  draw_entries: { group: 'rewards', icon: Sparkles },
  instant_win_play: { group: 'rewards', icon: Gift },
  grant_points: { group: 'loyalty', icon: Star },
  points_multiplier: { group: 'loyalty', icon: TrendingUp },
  tier_upgrade: { group: 'loyalty', icon: Award },
};

export function conditionMeta(type: string): { group: ConditionGroup; icon: LucideIcon } {
  return isKnownConditionType(type) ? CONDITION_META[type] : { group: 'custom', icon: Sparkles };
}

export function actionMeta(type: string): { group: ActionGroup; icon: LucideIcon } {
  return isKnownActionType(type) ? ACTION_META[type] : { group: 'custom', icon: Gift };
}

/** The records a UUID parameter picks from. */
export type EntityKind = 'products' | 'categories' | 'branches' | 'segments' | 'prizes' | 'draws';

const ENTITY_PARAMS: Readonly<Record<string, EntityKind>> = {
  productIds: 'products',
  productId: 'products',
  categoryIds: 'categories',
  branchIds: 'branches',
  segmentIds: 'segments',
  giftId: 'prizes',
  drawId: 'draws',
};

export function entityOf(param: string): EntityKind | null {
  return ENTITY_PARAMS[param] ?? null;
}

/** How an integer parameter is edited: basis points as a percentage or a multiplier, else as is. */
export function intDisplayOf(actionType: string, param: string): 'percent' | 'multiplier' | 'plain' {
  if (actionType === 'points_multiplier' && param === 'basisPoints') return 'multiplier';
  if (/basisPoints$/i.test(param)) return 'percent';
  return 'plain';
}

/** "maxEntries" → "Max entries": the label of a parameter the catalogs do not name. */
export function humanize(name: string): string {
  const spaced = name
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
