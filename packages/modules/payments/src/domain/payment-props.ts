import { type CustomerId, type Money, type OrganizationId } from '@pravah/kernel';
import {
  type CollectionMode,
  type GatewayProvider,
  type PaymentFlow,
  type PaymentMethod,
  type PaymentReferenceType,
  type PaymentStatus,
} from './constants';
import { type PaymentId } from './ids';
import { type GatewayNotes } from './notes';
import { type RefundProps } from './refund';

/** The persisted state of a payment (one gateway order and the attempt that settled it). */
export interface PaymentProps {
  readonly id: PaymentId;
  readonly organizationId: OrganizationId;
  readonly flow: PaymentFlow;
  readonly referenceType: PaymentReferenceType;
  readonly referenceId: string;
  readonly customerId: CustomerId | null;
  readonly provider: GatewayProvider;
  /** Null for platform billing, which always uses the platform account. */
  readonly collectionMode: CollectionMode | null;
  readonly gatewayOrderId: string | null;
  readonly gatewayPaymentId: string | null;
  readonly status: PaymentStatus;
  readonly amount: Money;
  readonly fee: Money | null;
  readonly tax: Money | null;
  readonly method: PaymentMethod | null;
  readonly idempotencyKey: string;
  readonly description: string | null;
  readonly metadata: GatewayNotes;
  readonly authorizedAt: Date | null;
  readonly capturedAt: Date | null;
  readonly failedAt: Date | null;
  readonly failureReason: string | null;
  readonly refunds: readonly RefundProps[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
