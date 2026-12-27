import { type Money, type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider } from './constants';
import { type SettlementId } from './ids';

/**
 * A payout from the gateway to a bank account (`settlements`). `organizationId` is null for the
 * platform account's own settlements (Route collections before transfer, platform billing).
 */
export interface Settlement {
  readonly id: SettlementId;
  readonly organizationId: OrganizationId | null;
  readonly provider: GatewayProvider;
  readonly providerSettlementId: string;
  readonly amount: Money;
  readonly fees: Money;
  readonly tax: Money;
  readonly status: string;
  readonly utr: string | null;
  readonly settledAt: Date;
  readonly gatewayPaymentIds: readonly string[];
}
