import { type AnyEventHandler } from '@pravah/events';
import { createMemberInvitedHandler, createNewLoginDetectedHandler } from './account';
import {
  createInvoiceOverdueHandler,
  createInvoicePaymentRecordedHandler,
  createPlanLimitReachedHandler,
  createStockLowHandler,
} from './business';
import {
  createClaimApprovedHandler,
  createClaimRejectedHandler,
  createClaimSubmittedHandler,
} from './claims';
import { createAnnouncementPublishedHandler, createInvoiceIssuedHandler } from './customers';
import {
  createDrawCompletedHandler,
  createDrawScheduledHandler,
  createWinnerAnnouncedHandler,
} from './draws';
import { createOrderStatusChangedHandler } from './orders';
import { type HandlerDeps } from './support';
import {
  createVoucherExpiredHandler,
  createVoucherIssuedHandler,
  createVoucherRedeemedHandler,
  createVoucherRevokedHandler,
} from './vouchers';

/** Every handler this module registers with the event worker. */
export function createNotificationHandlers(deps: HandlerDeps): readonly AnyEventHandler[] {
  return [
    createOrderStatusChangedHandler(deps),
    createClaimSubmittedHandler(deps),
    createClaimApprovedHandler(deps),
    createClaimRejectedHandler(deps),
    createVoucherIssuedHandler(deps),
    createVoucherExpiredHandler(deps),
    createVoucherRedeemedHandler(deps),
    createVoucherRevokedHandler(deps),
    createDrawScheduledHandler(deps),
    createDrawCompletedHandler(deps),
    createWinnerAnnouncedHandler(deps),
    createStockLowHandler(deps),
    createInvoiceOverdueHandler(deps),
    createInvoicePaymentRecordedHandler(deps),
    createPlanLimitReachedHandler(deps),
    createNewLoginDetectedHandler(deps),
    createMemberInvitedHandler(deps),
    createAnnouncementPublishedHandler(deps),
    createInvoiceIssuedHandler(deps),
  ];
}

export * from './account';
export * from './business';
export * from './claims';
export * from './customers';
export * from './draws';
export * from './orders';
export { type HandlerDeps } from './support';
export * from './vouchers';
