import { Money, ok } from '@pravah/kernel';
import { compactLines, credit, debit } from '../journal-line';
import { dateOf, moneyOf, type PostingRule } from './types';

export const PAYMENT_SOURCE_TYPES = {
  gatewayFee: 'payment_fee',
  refund: 'payment_refund',
} as const;

/**
 * Only the gateway fee: the receipt itself arrives as `InvoicePaymentRecorded`. Dr Bank Charges
 * (+ Dr GST Input on the fee) / Cr Bank. Platform billing (the business paying us) is not their ledger.
 */
export const paymentCapturedRule: PostingRule<'PaymentCaptured'> = (event, context) => {
  const p = event.payload;
  if (p.flow === 'platform_billing' || p.fee === null) return ok(null);
  const fee = moneyOf(p.fee);
  const tax = p.tax === null ? Money.zero(fee.currency.code) : moneyOf(p.tax);
  if (fee.isZero() && tax.isZero()) return ok(null);
  const charges = context.mapping.require('bank_charges');
  if (!charges.ok) return charges;
  const bank = context.mapping.require('bank');
  if (!bank.ok) return bank;
  const gstInput = context.mapping.require('gst_input');
  if (!gstInput.ok) return gstInput;
  return ok({
    journalDate: dateOf(p.capturedAt, context.settings),
    narration: `${p.provider} fee on payment ${p.providerPaymentId}`,
    sourceType: PAYMENT_SOURCE_TYPES.gatewayFee,
    sourceId: p.paymentId,
    branchId: null,
    lines: compactLines([
      debit(charges.value, fee),
      debit(gstInput.value, tax),
      credit(bank.value, fee.add(tax)),
    ]),
  });
};

/** Money going back to the customer: Dr AR / Cr Bank. */
export const paymentRefundedRule: PostingRule<'PaymentRefunded'> = (event, context) => {
  const p = event.payload;
  if (p.flow === 'platform_billing') return ok(null);
  const ar = context.mapping.require('ar');
  if (!ar.ok) return ar;
  const bank = context.mapping.require('bank');
  if (!bank.ok) return bank;
  const amount = moneyOf(p.amount);
  const customer =
    p.customerId === null ? {} : { partyType: 'customer' as const, partyId: p.customerId };
  return ok({
    journalDate: dateOf(p.refundedAt, context.settings),
    narration: `Refund ${p.isPartial ? '(partial) ' : ''}of payment: ${p.reason}`,
    sourceType: PAYMENT_SOURCE_TYPES.refund,
    sourceId: p.refundId,
    branchId: null,
    lines: compactLines([debit(ar.value, amount, customer), credit(bank.value, amount)]),
  });
};
