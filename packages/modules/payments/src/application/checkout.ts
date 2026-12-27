import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import {
  type CheckoutDescriptor,
  type CheckoutDisplay,
  type CheckoutPrefill,
} from '../domain/checkout';
import { PaymentErrors } from '../domain/errors';
import { type PaymentGateway } from '../domain/gateway';
import { type GatewayAccount } from '../domain/gateway-account';
import { paymentNotes } from '../domain/notes';
import { type Payment } from '../domain/payment';
import { isCheckoutOpen } from '../domain/payment-status';
import { canViewPayments } from './access';
import { type PaymentsDeps } from './deps';

/** The name the payer sees: the business's payee name for collections, the platform otherwise. */
export function checkoutName(
  payment: Payment,
  account: GatewayAccount | null,
  deps: PaymentsDeps,
): string {
  if (payment.props.flow === 'platform_billing') return deps.config.checkoutName;
  return account?.payeeName ?? deps.config.checkoutName;
}

export function checkoutDisplay(
  payment: Payment,
  account: GatewayAccount | null,
  prefill: CheckoutPrefill,
  deps: PaymentsDeps,
): CheckoutDisplay {
  return {
    name: checkoutName(payment, account, deps),
    description: payment.props.description ?? 'Payment',
    prefill,
    themeColor: deps.config.themeColor,
  };
}

export function notesOf(payment: Payment): Readonly<Record<string, string>> {
  const p = payment.props;
  return paymentNotes({
    paymentId: p.id,
    organizationId: p.organizationId,
    flow: p.flow,
    referenceType: p.referenceType,
    referenceId: p.referenceId,
    metadata: p.metadata,
  });
}

/** Re-opens checkout for a stored order: only while it is open and only for an order (not a link). */
export async function describeCheckout(
  deps: PaymentsDeps,
  payment: Payment,
  prefill: CheckoutPrefill,
): AsyncResult<CheckoutDescriptor> {
  const p = payment.props;
  if (!isCheckoutOpen(p.status) || p.gatewayOrderId === null) {
    return err(PaymentErrors.CheckoutUnavailable({ paymentId: p.id, status: p.status }));
  }
  const account = await accountFor(deps, payment);
  if (!account.ok) return account;
  const gateway = await gatewayFor(deps, payment, account.value);
  if (!gateway.ok) return gateway;
  return gateway.value.describeCheckout({
    orderId: p.gatewayOrderId,
    amount: p.amount,
    notes: notesOf(payment),
    display: checkoutDisplay(payment, account.value, prefill, deps),
  });
}

/** The organization's collection account for business collections; none for platform billing. */
export async function accountFor(
  deps: PaymentsDeps,
  payment: Payment,
): AsyncResult<GatewayAccount | null> {
  if (payment.props.flow === 'platform_billing') return ok(null);
  // Callers authorized access to the payment first (members or its paying customer).
  return deps.accounts.findForCheckout(payment.props.organizationId);
}

/** The gateway a stored payment lives on: the connected account it was created on, else the platform. */
export async function gatewayFor(
  deps: PaymentsDeps,
  payment: Payment,
  account: GatewayAccount | null,
): AsyncResult<PaymentGateway> {
  return payment.props.collectionMode === 'connected'
    ? deps.gateways.forAccount(account)
    : ok(deps.gateways.platform());
}

/**
 * Who may see one payment: members who view the organization's payments, the service role, platform
 * admins, and the customer whose linked record owns the invoice it pays (proven through the sales
 * read, which answers only for the customer's own invoices). Anyone else gets "not found".
 */
export async function authorizePaymentAccess(
  deps: PaymentsDeps,
  payment: Payment,
  ctx: ActorContext,
): AsyncResult<void> {
  const p = payment.props;
  if (canViewPayments(ctx, p.organizationId)) return ok();
  if (ctx.actorId !== null && p.flow === 'business_collection' && p.referenceType === 'invoice') {
    const owned = await deps.invoices.findForCustomer(
      ctx.actorId,
      p.organizationId,
      asId(p.referenceId),
    );
    if (!owned.ok) return owned;
    if (owned.value !== null && owned.value.organizationId === p.organizationId) return ok();
  }
  return err(PaymentErrors.PaymentNotFound({ paymentId: p.id }));
}

export async function loadPayment(
  deps: PaymentsDeps,
  paymentId: string,
): AsyncResult<Payment, DomainError> {
  const found = await deps.payments.findById(asId(paymentId));
  if (!found.ok) return found;
  return found.value === null ? err(PaymentErrors.PaymentNotFound({ paymentId })) : ok(found.value);
}
