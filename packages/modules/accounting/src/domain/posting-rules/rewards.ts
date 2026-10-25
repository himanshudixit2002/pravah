import { type Money, ok } from '@pravah/kernel';
import { compactLines, credit, debit } from '../journal-line';
import { toIsoDate } from '../dates';
import { dateOf, moneyOf, type PostingRule } from './types';

export const REWARD_SOURCE_TYPES = {
  voucher: 'voucher_redemption',
  prize: 'prize_fulfilment',
  pointsEarned: 'points_earned',
  pointsRedeemed: 'points_redeemed',
  pointsExpired: 'points_expired',
} as const;

/**
 * ADR-0012: a voucher applied as a price reduction is already inside the net invoice (no entry);
 * a voucher used as payment after billing is Dr Promotional Expense / Cr AR.
 */
export const voucherRedeemedRule: PostingRule<'VoucherRedeemed'> = (event, context) => {
  const p = event.payload;
  if (p.accountingTreatment === 'discount_allowed') return ok(null);
  const promo = context.mapping.require('promotional_expense');
  if (!promo.ok) return promo;
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  const value = moneyOf(p.value);
  return ok({
    journalDate: dateOf(p.redeemedAt, context.settings),
    narration: `Voucher redeemed as payment`,
    sourceType: REWARD_SOURCE_TYPES.voucher,
    sourceId: p.voucherId,
    branchId: null,
    lines: compactLines([
      debit(promo.value, value),
      credit(ar.value, value, { partyType: 'customer', partyId: p.customerId }),
    ]),
  });
};

/** Dr Promotional Expense / Cr Inventory (stock prize) or Cr Cash (cash prize). Vouchers: no entry. */
export const prizeFulfilledRule: PostingRule<'PrizeFulfilled'> = (event, context) => {
  const p = event.payload;
  if (p.costSource === 'voucher') return ok(null);
  const promo = context.mapping.require('promotional_expense');
  if (!promo.ok) return promo;
  const source = context.mapping.require(p.costSource === 'inventory' ? 'inventory' : 'cash');
  if (!source.ok) return source;
  const value = moneyOf(p.value);
  return ok({
    journalDate: dateOf(p.fulfilledAt, context.settings),
    narration: `Prize fulfilled from ${p.costSource}`,
    sourceType: REWARD_SOURCE_TYPES.prize,
    sourceId: p.winnerId,
    branchId: null,
    lines: compactLines([debit(promo.value, value), credit(source.value, value)]),
  });
};

function pointsValue(points: number, context: Parameters<PostingRule>[1]): Money {
  return context.settings.loyaltyPointValue.multiply(points);
}

/** Liability model: Dr Loyalty Expense / Cr Loyalty Liability at redemption value. */
export const pointsEarnedRule: PostingRule<'PointsEarned'> = (event, context) => {
  const p = event.payload;
  const value = pointsValue(p.points, context);
  if (value.isZero()) return ok(null);
  const expense = context.mapping.require('loyalty_expense');
  if (!expense.ok) return expense;
  const liability = context.mapping.require('loyalty_liability');
  if (!liability.ok) return liability;
  return ok({
    journalDate: toIsoDate(new Date(event.occurredAt), context.settings.timeZone),
    narration: `${p.points} loyalty points earned`,
    sourceType: REWARD_SOURCE_TYPES.pointsEarned,
    sourceId: p.entryId,
    branchId: null,
    lines: compactLines([debit(expense.value, value), credit(liability.value, value)]),
  });
};

/** Dr Loyalty Liability / Cr AR at the value the engagement module settled. */
export const pointsRedeemedRule: PostingRule<'PointsRedeemed'> = (event, context) => {
  const p = event.payload;
  const value = moneyOf(p.value);
  if (value.isZero()) return ok(null);
  const liability = context.mapping.require('loyalty_liability');
  if (!liability.ok) return liability;
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  return ok({
    journalDate: toIsoDate(new Date(event.occurredAt), context.settings.timeZone),
    narration: `${p.points} loyalty points redeemed`,
    sourceType: REWARD_SOURCE_TYPES.pointsRedeemed,
    sourceId: p.entryId,
    branchId: null,
    lines: compactLines([
      debit(liability.value, value),
      credit(ar.value, value, { partyType: 'customer', partyId: p.customerId }),
    ]),
  });
};

/** Expired points release the liability: Dr Loyalty Liability / Cr Loyalty Expense. */
export const pointsExpiredRule: PostingRule<'PointsExpired'> = (event, context) => {
  const p = event.payload;
  const value = pointsValue(p.points, context);
  if (value.isZero()) return ok(null);
  const liability = context.mapping.require('loyalty_liability');
  if (!liability.ok) return liability;
  const expense = context.mapping.require('loyalty_expense');
  if (!expense.ok) return expense;
  return ok({
    journalDate: toIsoDate(new Date(event.occurredAt), context.settings.timeZone),
    narration: `${p.points} loyalty points expired`,
    sourceType: REWARD_SOURCE_TYPES.pointsExpired,
    sourceId: p.entryId,
    branchId: null,
    lines: compactLines([debit(liability.value, value), credit(expense.value, value)]),
  });
};
