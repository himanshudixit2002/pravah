import { type AnyEventHandler } from '@pravah/events';
import {
  onCampaignActivated,
  onCampaignEnded,
  onCampaignPaused,
  onCouponRedeemed,
  onRewardGranted,
  onVoucherExpired,
  onVoucherIssued,
  onVoucherRedeemed,
  onVoucherRevoked,
} from './campaigns';
import {
  onExpenseRecorded,
  onGoodsReceived,
  onInventoryIssued,
  onStockAdjusted,
  onStockLow,
  onVendorBillPaid,
  onVendorBillRecorded,
} from './costs';
import {
  onClaimApproved,
  onClaimRejected,
  onClaimSubmitted,
  onDrawCompleted,
  onDrawScheduled,
  onOrderPlaced,
  onOrderStatusChanged,
} from './engagement';
import { onPaymentCaptured, onPaymentRefunded } from './payments';
import {
  onCustomerCreated,
  onOrganizationCreated,
  onSubscriptionChanged,
  onUserRegistered,
} from './platform';
import {
  onCreditNoteIssued,
  onInvoiceIssued,
  onInvoicePaymentRecorded,
  onInvoiceVoided,
} from './sales';
import { type HandlerDeps } from './support';

/** Every reporting subscriber; register them all with the event dispatcher. */
export function reportingHandlers(deps: HandlerDeps): readonly AnyEventHandler[] {
  return [
    onInvoiceIssued(deps),
    onInvoiceVoided(deps),
    onInvoicePaymentRecorded(deps),
    onCreditNoteIssued(deps),
    onPaymentCaptured(deps),
    onPaymentRefunded(deps),
    onVendorBillRecorded(deps),
    onVendorBillPaid(deps),
    onExpenseRecorded(deps),
    onInventoryIssued(deps),
    onGoodsReceived(deps),
    onStockLow(deps),
    onStockAdjusted(deps),
    onCampaignActivated(deps),
    onCampaignPaused(deps),
    onCampaignEnded(deps),
    onRewardGranted(deps),
    onVoucherIssued(deps),
    onVoucherRedeemed(deps),
    onVoucherExpired(deps),
    onVoucherRevoked(deps),
    onCouponRedeemed(deps),
    onClaimSubmitted(deps),
    onClaimApproved(deps),
    onClaimRejected(deps),
    onDrawScheduled(deps),
    onDrawCompleted(deps),
    onOrderPlaced(deps),
    onOrderStatusChanged(deps),
    onSubscriptionChanged(deps),
    onOrganizationCreated(deps),
    onUserRegistered(deps),
    onCustomerCreated(deps),
  ];
}

export { handlerName, type HandlerDeps } from './support';
