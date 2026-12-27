import { Money, type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider, type TransferStatus } from './constants';
import { type PaymentId, type TransferId } from './ids';

/**
 * A Route transfer (`payment_transfers`): after a business collection is captured on the platform
 * account, its amount minus the platform's collection fee moves to the organization's linked account.
 */
export interface Transfer {
  readonly id: TransferId;
  readonly organizationId: OrganizationId;
  readonly paymentId: PaymentId;
  readonly provider: GatewayProvider;
  readonly linkedAccountId: string;
  readonly gatewayTransferId: string | null;
  readonly amount: Money;
  readonly platformFee: Money;
  readonly status: TransferStatus;
  readonly processedAt: Date | null;
  readonly failureReason: string | null;
  readonly createdAt: Date;
}

export interface RouteSplit {
  readonly transfer: Money;
  readonly platformFee: Money;
}

export const BASIS_POINTS_PER_UNIT = 10_000n;

/**
 * Splits a captured amount into the transfer and the platform fee. The fee is rounded half up in
 * paise and never exceeds the amount, so `transfer + platformFee = captured` exactly (property test).
 */
export function splitForRoute(captured: Money, feeBasisPoints: bigint): RouteSplit {
  if (feeBasisPoints < 0n || feeBasisPoints > BASIS_POINTS_PER_UNIT) {
    throw new RangeError(`fee basis points must be within 0..10000, got ${feeBasisPoints}`);
  }
  const fee = Money.min(
    captured.multiplyRational(feeBasisPoints, BASIS_POINTS_PER_UNIT, 'HALF_UP'),
    captured,
  );
  return { transfer: captured.subtract(fee), platformFee: fee };
}
