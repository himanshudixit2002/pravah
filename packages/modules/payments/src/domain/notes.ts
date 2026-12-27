import { type PaymentFlow, type PaymentReferenceType } from './constants';

/**
 * Notes travel with every gateway object (order, link, refund, transfer, subscription) and come back
 * in webhooks, so a webhook can be routed to our records even when the gateway id is new to us.
 */
export const PRAVAH_NOTES = {
  paymentId: 'pravah_payment_id',
  organizationId: 'pravah_organization_id',
  flow: 'pravah_flow',
  referenceType: 'pravah_reference_type',
  referenceId: 'pravah_reference_id',
  refundId: 'pravah_refund_id',
  linkId: 'pravah_link_id',
  transferId: 'pravah_transfer_id',
  billingSubscriptionId: 'pravah_billing_subscription_id',
} as const;

export const RESERVED_NOTE_PREFIX = 'pravah_';

export type GatewayNotes = Readonly<Record<string, string>>;

export function paymentNotes(input: {
  readonly paymentId: string;
  readonly organizationId: string;
  readonly flow: PaymentFlow;
  readonly referenceType: PaymentReferenceType;
  readonly referenceId: string;
  readonly metadata: GatewayNotes;
}): GatewayNotes {
  return {
    ...input.metadata,
    [PRAVAH_NOTES.paymentId]: input.paymentId,
    [PRAVAH_NOTES.organizationId]: input.organizationId,
    [PRAVAH_NOTES.flow]: input.flow,
    [PRAVAH_NOTES.referenceType]: input.referenceType,
    [PRAVAH_NOTES.referenceId]: input.referenceId,
  };
}

export function readNote(notes: GatewayNotes, key: string): string | null {
  const value = notes[key];
  return value === undefined || value === '' ? null : value;
}
