import { type Money, type OrganizationId } from '@pravah/kernel';
import { type GatewayProvider, type PaymentLinkStatus } from './constants';
import { type InvoiceId, type PaymentId, type PaymentLinkId } from './ids';
import { defineStateMachine } from './state-machine';

/** A hosted payment page for an invoice (`payment_links`), backed by a `created` payment row. */
export interface PaymentLink {
  readonly id: PaymentLinkId;
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly paymentId: PaymentId;
  readonly provider: GatewayProvider;
  readonly gatewayLinkId: string;
  readonly shortUrl: string;
  readonly amount: Money;
  readonly status: PaymentLinkStatus;
  readonly expiresAt: Date | null;
  readonly paidAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly createdAt: Date;
}

export type PaymentLinkEvent = 'pay' | 'cancel' | 'expire';

export const paymentLinkStateMachine = defineStateMachine<PaymentLinkStatus, PaymentLinkEvent>(
  'payment_link',
  {
    created: { pay: 'paid', cancel: 'cancelled', expire: 'expired' },
    paid: {},
    cancelled: {},
    expired: {},
  },
);

export function isLinkActive(link: PaymentLink, now: Date): boolean {
  return (
    link.status === 'created' &&
    (link.expiresAt === null || link.expiresAt.getTime() > now.getTime())
  );
}
