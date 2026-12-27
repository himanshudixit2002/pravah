import {
  CommonErrors,
  Money,
  asId,
  ensureRemaining,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { Invoice } from '../domain/invoice';
import { type PendingOrder, type WriteMeta } from '../domain/ports';
import { type InvoiceDto } from '../contracts/dtos';
import {
  CreateInvoiceFromOrderInputSchema,
  type CreateInvoiceFromOrderInput,
} from '../contracts/invoice-inputs';
import { PERMISSIONS, requireAnyMember } from './access';
import { type SalesDeps } from './deps';
import { buildContent } from './document-builder';
import { moneyDto, quantityDto, toInvoiceDto } from './dto';
import { loadInvoice } from './invoice-support';
import { moneyOf, parseInput, quantityOf, writeMeta } from './support';

type Deps = Pick<
  SalesDeps,
  'invoices' | 'payments' | 'pendingOrders' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax' | 'entitlements'
>;

/**
 * Invoices a delivered storefront order from the lines its `OrderPlaced` event carried (sales keeps
 * them by order id), at the prices the customer agreed to. The invoice is issued with the
 * idempotency key `order:<orderId>`, and gateway payments captured for the order are applied, so
 * a pay-online order ends up paid. Running it again returns the same invoice. Called by the
 * orders module and by the `OrderStatusChanged` handler.
 */
export class CreateInvoiceFromOrderUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateInvoiceFromOrderInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireAnyMember(ctx, ['order.manage', PERMISSIONS.create]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateInvoiceFromOrderInputSchema, input);
    if (!parsed.ok) return parsed;
    const inline = parsed.value.order;
    if (inline !== undefined) {
      const total = inline.lines.reduce(
        (sum, l) => sum.add(moneyOf(l.unitPrice).multiplyRational(quantityOf(l.quantity).scaled, 1000n)),
        Money.zero(inline.lines[0]?.unitPrice.currency ?? 'INR'),
      );
      const stored = await this.deps.pendingOrders.store({
        organizationId: orgId.value,
        orderId: parsed.value.orderId,
        orderNumber: inline.orderNumber,
        customerId: asId<'CustomerId'>(inline.customerId),
        branchId: inline.branchId === null ? null : asId<'BranchId'>(inline.branchId),
        lines: inline.lines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          quantity: quantityOf(l.quantity),
          unitPrice: moneyOf(l.unitPrice),
        })),
        total,
        placedAt: new Date(inline.placedAt),
        invoiceId: null,
        payments: [],
      });
      if (!stored.ok) return stored;
    }
    const pending = await this.deps.pendingOrders.find(orgId.value, parsed.value.orderId);
    if (!pending.ok) return pending;
    if (pending.value === null) return err(CommonErrors.NotFound({ orderId: parsed.value.orderId }));
    const order = pending.value;
    const meta = writeMeta(ctx);
    let invoice = order.invoiceId === null ? null : await this.loadExisting(ctx, orgId.value, order.invoiceId);
    if (invoice === null) {
      const found = await this.deps.invoices.findBySource(orgId.value, 'order', order.orderId, null);
      if (!found.ok) return found;
      invoice = found.value;
    }
    if (invoice === null) {
      const draft = await this.draftFor(orgId.value, order, ctx);
      if (!draft.ok) return draft;
      invoice = draft.value;
    }
    if (invoice.status === 'draft') {
      const remaining = await ensureRemaining(this.deps.entitlements, orgId.value, 'invoices_per_month');
      if (!remaining.ok) return remaining;
      const issued = await this.deps.invoices.issue(
        {
          organizationId: orgId.value,
          invoiceId: invoice.id,
          idempotencyKey: `order:${order.orderId}`,
          stockAlreadyIssued: parsed.value.stockAlreadyIssued,
        },
        meta,
      );
      if (!issued.ok) return issued;
      invoice = issued.value.invoice;
    }
    for (const payment of order.payments) {
      const applied = await this.applyPayment(orgId.value, invoice, payment, meta);
      if (!applied.ok) return applied;
      invoice = applied.value;
    }
    const linked = await this.deps.pendingOrders.markInvoiced(orgId.value, order.orderId, invoice.id);
    return linked.ok ? ok(toInvoiceDto(invoice)) : linked;
  }

  private async loadExisting(ctx: ActorContext, org: OrganizationId, id: string): Promise<Invoice | null> {
    const found = await loadInvoice(this.deps.invoices, ctx, org, id);
    return found.ok ? found.value : null;
  }

  private async draftFor(org: OrganizationId, order: PendingOrder, ctx: ActorContext): AsyncResult<Invoice> {
    const productOnly = order.lines.filter((l) => l.variantId === null).map((l) => l.productId);
    const defaults = new Map<string, string>();
    if (productOnly.length > 0) {
      const snaps = await this.deps.catalog.productSnapshots(org, productOnly);
      if (!snaps.ok) return snaps;
      for (const s of snaps.value) defaults.set(s.productId, s.variantId);
    }
    const lines = order.lines.map((l) => ({
      variantId: l.variantId ?? defaults.get(l.productId) ?? null,
      productId: l.productId,
      quantity: quantityDto(l.quantity),
      unitPrice: moneyDto(l.unitPrice),
    }));
    const built = await buildContent(this.deps, org, {
      branchId: order.branchId,
      customerId: order.customerId,
      lines,
    });
    if (!built.ok) return built;
    const draft = Invoice.createDraft({
      ...built.value.content,
      id: asId<'InvoiceId'>(this.deps.ids.next()),
      organizationId: org,
      currency: built.value.settings.currency,
      isProforma: false,
      source: { type: 'order', id: order.orderId, period: null },
      paymentTermsDays: 0,
      notes: `Order ${order.orderNumber}`,
      appliedRewards: [],
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!draft.ok) return draft;
    return this.deps.invoices.saveDraft(draft.value, null, writeMeta(ctx));
  }

  private async applyPayment(
    org: OrganizationId,
    invoice: Invoice,
    payment: PendingOrder['payments'][number],
    meta: WriteMeta,
  ): AsyncResult<Invoice> {
    if (invoice.outstanding().isZero()) return ok(invoice);
    const amount = payment.amount.greaterThan(invoice.outstanding()) ? invoice.outstanding() : payment.amount;
    const recorded = await this.deps.payments.record(
      {
        id: asId<'PaymentRecordId'>(this.deps.ids.next()),
        organizationId: org,
        invoiceId: invoice.id,
        method: payment.method,
        amount,
        reference: payment.paymentId,
        bankAccountId: null,
        receivedAt: payment.capturedAt,
        gatewayPaymentId: payment.paymentId,
        idempotencyKey: null,
        notes: null,
      },
      meta,
    );
    return recorded.ok ? ok(recorded.value.invoice) : recorded;
  }
}
