import {
  asId,
  CommonErrors,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Result,
  type DomainError,
} from '@pravah/kernel';
import { type CheckoutPrefill } from '../domain/checkout';
import { type PaymentFlow, type PaymentReferenceType } from '../domain/constants';
import { PaymentErrors } from '../domain/errors';
import { type PayableInvoice } from '../domain/ports';
import { requireBillingManager, requireCollector } from './access';
import { type PaymentsDeps } from './deps';

/** What is being paid, read from the module that owns it: never the client's word for the amount. */
export interface PayableTarget {
  /** The most that may be collected now. */
  readonly due: Money;
  readonly customerId: CustomerId | null;
  readonly description: string;
  readonly prefill: CheckoutPrefill;
  /** True when a customer pays their own document (the write goes through the service role). */
  readonly onBehalfOfCustomer: boolean;
}

export interface TargetRequest {
  readonly organizationId: OrganizationId;
  readonly flow: PaymentFlow;
  readonly referenceType: PaymentReferenceType;
  readonly referenceId: string;
  readonly customerId: CustomerId | null;
  readonly payer: 'member' | 'customer';
  /** Orders and storefront checkouts are priced by their owning module, which states the amount. */
  readonly statedAmount: Money | null;
}

function invoiceTarget(
  invoice: PayableInvoice,
  onBehalfOfCustomer: boolean,
): Result<PayableTarget> {
  if (!invoice.payable || !invoice.outstanding.isPositive()) {
    return err(PaymentErrors.ReferenceNotPayable({ invoiceId: invoice.invoiceId }));
  }
  return ok({
    due: invoice.outstanding,
    customerId: invoice.customerId,
    description:
      invoice.invoiceNumber === null ? 'Invoice payment' : `Invoice ${invoice.invoiceNumber}`,
    prefill: {
      name: invoice.customerName,
      email: invoice.customerEmail,
      contact: invoice.customerPhone,
    },
    onBehalfOfCustomer,
  });
}

/** A signed-in customer may pay only an invoice of a customer record linked to them. */
async function customerInvoice(
  deps: PaymentsDeps,
  request: TargetRequest,
  ctx: ActorContext,
): AsyncResult<PayableTarget> {
  const actor = requireActor(ctx);
  if (!actor.ok) return actor;
  if (request.flow !== 'business_collection' || request.referenceType !== 'invoice') {
    return err(CommonErrors.Forbidden({ reason: 'customers pay their own invoices only' }));
  }
  const found = await deps.invoices.findForCustomer(
    actor.value,
    request.organizationId,
    asId(request.referenceId),
  );
  if (!found.ok) return found;
  if (found.value?.organizationId !== request.organizationId) {
    return err(PaymentErrors.ReferenceNotFound({ referenceId: request.referenceId }));
  }
  return invoiceTarget(found.value, true);
}

async function memberTarget(
  deps: PaymentsDeps,
  request: TargetRequest,
  ctx: ActorContext,
): AsyncResult<PayableTarget> {
  const { organizationId, referenceId } = request;
  if (request.flow === 'platform_billing') {
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    if (request.referenceType !== 'invoice') {
      // Subscriptions are charged by the gateway itself (autopay), never through a one-off order.
      return err(
        PaymentErrors.ReferenceUnsupported({
          flow: request.flow,
          referenceType: request.referenceType,
        }),
      );
    }
    const found = await deps.billingInvoices.find(organizationId, asId(referenceId));
    if (!found.ok) return found;
    if (found.value === null) return err(PaymentErrors.ReferenceNotFound({ referenceId }));
    if (found.value.status !== 'due') {
      return err(PaymentErrors.ReferenceNotPayable({ referenceId, status: found.value.status }));
    }
    return ok({
      due: found.value.total,
      customerId: null,
      description: `Platform invoice ${found.value.number}`,
      prefill: { name: null, email: null, contact: null },
      onBehalfOfCustomer: false,
    });
  }
  const allowed = requireCollector(ctx, organizationId);
  if (!allowed.ok) return allowed;
  if (request.referenceType === 'invoice') {
    const found = await deps.invoices.findForOrganization(organizationId, asId(referenceId));
    if (!found.ok) return found;
    if (found.value === null) return err(PaymentErrors.ReferenceNotFound({ referenceId }));
    return invoiceTarget(found.value, false);
  }
  if (request.statedAmount === null) {
    return err(CommonErrors.ValidationFailed({ field: 'amount', reason: 'required for orders' }));
  }
  return ok({
    due: request.statedAmount,
    customerId: request.customerId,
    description: request.referenceType === 'order' ? 'Order payment' : 'Checkout',
    prefill: { name: null, email: null, contact: null },
    onBehalfOfCustomer: false,
  });
}

/** Authorizes the payer and reads what is due on the reference. */
export function resolvePayableTarget(
  deps: PaymentsDeps,
  request: TargetRequest,
  ctx: ActorContext,
): AsyncResult<PayableTarget, DomainError> {
  return request.payer === 'customer'
    ? customerInvoice(deps, request, ctx)
    : memberTarget(deps, request, ctx);
}

/** The amount to collect: the stated part of what is due, or all of it. */
export function amountToCollect(target: PayableTarget, requested: Money | null): Result<Money> {
  const amount = requested ?? target.due;
  if (!amount.currency.equals(target.due.currency)) {
    return err(PaymentErrors.CurrencyMismatch({ expected: target.due.currency.code }));
  }
  if (!amount.isPositive()) return err(PaymentErrors.InvalidAmount({ amount: amount.toJSON() }));
  if (amount.greaterThan(target.due)) {
    return err(
      PaymentErrors.AmountExceedsOutstanding({
        due: target.due.toJSON(),
        requested: amount.toJSON(),
      }),
    );
  }
  return ok(amount);
}
