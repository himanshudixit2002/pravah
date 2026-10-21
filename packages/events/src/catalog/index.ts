import { accountingEvents } from './accounting';
import { billingEvents } from './billing-plans';
import { catalogEvents } from './catalog';
import { customerEvents } from './customers';
import { engagementEvents } from './engagement';
import { fileEvents } from './files';
import { identityEvents } from './identity-access';
import { inventoryEvents } from './inventory';
import { marketplaceEvents } from './marketplace';
import { notificationEvents } from './notifications';
import { orderEvents } from './orders-fulfillment';
import { organizationEvents } from './organizations';
import { paymentEvents } from './payments';
import { platformAdminEvents } from './platform-admin';
import { purchasingEvents } from './purchasing';
import { reviewEvents } from './reviews';
import { rewardEvents } from './rewards';
import { salesEvents } from './sales';

/**
 * The complete, versioned event catalog. Modules add events to their own file in this folder; the
 * catalog object is the single source of truth for names, versions and payload schemas.
 */
export const EventCatalog = {
  ...organizationEvents,
  ...identityEvents,
  ...billingEvents,
  ...catalogEvents,
  ...inventoryEvents,
  ...salesEvents,
  ...paymentEvents,
  ...orderEvents,
  ...customerEvents,
  ...purchasingEvents,
  ...accountingEvents,
  ...rewardEvents,
  ...engagementEvents,
  ...marketplaceEvents,
  ...reviewEvents,
  ...notificationEvents,
  ...fileEvents,
  ...platformAdminEvents,
} as const;

export * from './accounting';
export * from './billing-plans';
export * from './catalog';
export * from './customers';
export * from './engagement';
export * from './files';
export * from './identity-access';
export * from './inventory';
export * from './marketplace';
export * from './notifications';
export * from './orders-fulfillment';
export * from './organizations';
export * from './payments';
export * from './platform-admin';
export * from './purchasing';
export * from './reviews';
export * from './rewards';
export * from './sales';
