import { goodsReceivedRule, inventoryIssuedRule } from './inventory';
import { paymentCapturedRule, paymentRefundedRule } from './payments';
import { expenseRecordedRule, vendorBillPaidRule, vendorBillRecordedRule } from './purchasing';
import { PostingRuleRegistry } from './registry';
import {
  pointsEarnedRule,
  pointsExpiredRule,
  pointsRedeemedRule,
  prizeFulfilledRule,
  voucherRedeemedRule,
} from './rewards';
import { creditNoteIssuedRule, invoiceIssuedRule, invoicePaymentRecordedRule } from './sales';

/** The rules the product ships with (SPEC table + ADR-0012). `InvoiceVoided` reverses instead. */
export function defaultPostingRules(): PostingRuleRegistry {
  return new PostingRuleRegistry()
    .register('InvoiceIssued', invoiceIssuedRule)
    .register('InvoicePaymentRecorded', invoicePaymentRecordedRule)
    .register('CreditNoteIssued', creditNoteIssuedRule)
    .register('PaymentCaptured', paymentCapturedRule)
    .register('PaymentRefunded', paymentRefundedRule)
    .register('InventoryIssued', inventoryIssuedRule)
    .register('GoodsReceived', goodsReceivedRule)
    .register('VendorBillRecorded', vendorBillRecordedRule)
    .register('VendorBillPaid', vendorBillPaidRule)
    .register('ExpenseRecorded', expenseRecordedRule)
    .register('VoucherRedeemed', voucherRedeemedRule)
    .register('PrizeFulfilled', prizeFulfilledRule)
    .register('PointsEarned', pointsEarnedRule)
    .register('PointsRedeemed', pointsRedeemedRule)
    .register('PointsExpired', pointsExpiredRule);
}

export { PostingRuleRegistry, isEventNamed } from './registry';
export * from './types';
export {
  SALES_SOURCE_TYPES,
  invoiceIssuedRule,
  invoicePaymentRecordedRule,
  creditNoteIssuedRule,
  netSalesOf,
  taxLines,
} from './sales';
export { PAYMENT_SOURCE_TYPES, paymentCapturedRule, paymentRefundedRule } from './payments';
export { INVENTORY_SOURCE_TYPES, inventoryIssuedRule, goodsReceivedRule } from './inventory';
export {
  PURCHASING_SOURCE_TYPES,
  vendorBillRecordedRule,
  vendorBillPaidRule,
  expenseRecordedRule,
} from './purchasing';
export {
  REWARD_SOURCE_TYPES,
  voucherRedeemedRule,
  prizeFulfilledRule,
  pointsEarnedRule,
  pointsRedeemedRule,
  pointsExpiredRule,
} from './rewards';
