import {
  Money,
  asId,
  ensureFeature,
  ensureRemaining,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { resolvePlaceOfSupply } from '../domain/customer-snapshot';
import { SalesErrors } from '../domain/errors';
import { Invoice } from '../domain/invoice';
import { type CartFacts } from '../domain/ports';
import { planTenders, type TenderInput } from '../domain/pos';
import { prepareLines } from '../domain/pricing';
import { discountRewards, tenderRewards, type AppliedReward, type RedemptionQuote } from '../domain/redemption';
import { type PosReceiptDto } from '../contracts/dtos';
import { PosCheckoutInputSchema, type PosCheckoutInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadBuyer, priceDocument, resolveLines } from './document-builder';
import { moneyDto, toInvoiceDto, toPaymentDto } from './dto';
import { buildQr } from './invoice-support';
import { discountOf, moneyIn, orNull, parseInput, writeMeta } from './support';

type Deps = Pick<
  SalesDeps,
  | 'invoices'
  | 'cashSessions'
  | 'settings'
  | 'customers'
  | 'catalog'
  | 'ids'
  | 'tax'
  | 'rewards'
  | 'entitlements'
  | 'qrSigner'
  | 'publicBaseUrl'
  | 'logger'
>;

/**
 * The counter sale: cart (catalog prices, line and bill discounts) → coupons and vouchers through
 * `RewardsRedemptionPort` (discount-type codes reduce the taxable value, payment-type vouchers are
 * a tender: ADR-0012) → split payments (cash with change, UPI, card) → one `sales_pos_checkout`
 * call that creates, issues and settles the invoice atomically. Reserved codes are released when
 * the checkout fails. Needs the `pos` feature, an open cash session and plan headroom.
 */
export class PosCheckoutUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: PosCheckoutInput, ctx: ActorContext): AsyncResult<PosReceiptDto> {
    const orgId = requireMember(ctx, PERMISSIONS.pos);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(PosCheckoutInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const branch = requireBranch(ctx, v.branchId);
    if (!branch.ok) return branch;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'pos');
    if (!feature.ok) return feature;
    const session = await this.deps.cashSessions.findById(orgId.value, asId(v.cashSessionId));
    if (!session.ok) return session;
    const s = session.value?.snapshot();
    if (s?.status !== 'open' || s.branchId !== v.branchId) {
      return err(SalesErrors.CashSessionNotOpen({ branchId: v.branchId }));
    }
    const invoiceId = asId<'InvoiceId'>(v.invoiceId ?? this.deps.ids.next());
    const existing = await this.deps.invoices.findById(orgId.value, invoiceId);
    if (!existing.ok) return existing;
    let invoice: Invoice;
    let tenders: TenderInput[];
    if (existing.value !== null && existing.value.status !== 'draft') {
      // A retry after a lost response: the unit of work replays by idempotency key.
      invoice = existing.value;
      tenders = [];
    } else {
      const remaining = await ensureRemaining(this.deps.entitlements, orgId.value, 'invoices_per_month');
      if (!remaining.ok) return remaining;
      const prepared = await this.prepare(orgId.value, invoiceId, v, ctx);
      if (!prepared.ok) return prepared;
      invoice = prepared.value.invoice;
      tenders = prepared.value.tenders;
    }
    const applied = invoice.snapshot().appliedRewards;
    const checkout = await this.deps.invoices.checkout(
      { invoice, cashSessionId: asId(v.cashSessionId), tenders, idempotencyKey: v.idempotencyKey },
      writeMeta(ctx),
    );
    if (!checkout.ok) {
      if (existing.value === null) await this.release(orgId.value, invoiceId, applied, checkout.error.code);
      return checkout;
    }
    const issued = checkout.value.invoice;
    const qr = await buildQr(this.deps, issued);
    if (!qr.ok) return qr;
    if (issued.snapshot().qrSignature !== qr.value.signature) {
      const attached = await this.deps.invoices.attachQrSignature(orgId.value, issued.id, qr.value.signature);
      if (!attached.ok) return attached;
      issued.attachQrSignature(qr.value.signature);
    }
    const change = Money.sum(
      checkout.value.payments.map((p) => p.change()),
      issued.snapshot().currency,
    );
    return ok({
      invoice: toInvoiceDto(issued),
      payments: checkout.value.payments.map(toPaymentDto),
      change: moneyDto(change),
      outstanding: moneyDto(issued.outstanding()),
      qr: { token: qr.value.token, link: qr.value.link },
    });
  }

  private async prepare(
    org: OrganizationId,
    invoiceId: Invoice['id'],
    v: z.output<typeof PosCheckoutInputSchema>,
    ctx: ActorContext,
  ): AsyncResult<{ invoice: Invoice; tenders: TenderInput[] }> {
    const settings = await this.deps.settings.get(org);
    if (!settings.ok) return settings;
    const currency = settings.value.currency;
    const buyer = await loadBuyer(this.deps, org, orNull(v.customerId));
    if (!buyer.ok) return buyer;
    const pos = resolvePlaceOfSupply(null, buyer.value.customer, settings.value.supplierStateCode);
    if (!pos.ok) return pos;
    const lines = await resolveLines(this.deps, org, v.lines, currency);
    if (!lines.ok) return lines;
    const billDiscount = discountOf(v.billDiscount);
    const cart = prepareLines({ lines: lines.value, billDiscount, extraDiscounts: [], currency });
    if (!cart.ok) return cart;
    const facts: CartFacts = {
      organizationId: org,
      branchId: asId<'BranchId'>(v.branchId),
      customerId: buyer.value.customerId,
      cartTotal: Money.sum(
        cart.value.map((l) => l.net),
        currency,
      ),
      lines: cart.value.map((l) => ({
        productId: l.input.productId,
        variantId: l.input.variantId,
        categoryId: l.input.categoryId,
        quantity: l.input.quantity,
        net: l.net,
      })),
    };
    const quotes: RedemptionQuote[] = [];
    for (const code of v.codes) {
      const checked = await this.deps.rewards.validateCode(code, facts);
      if (!checked.ok) return checked;
      if (!checked.value.valid) return err(SalesErrors.RedemptionRejected({ code, reason: checked.value.reason }));
      quotes.push(checked.value.quote);
    }
    const discounts = quotes.filter((q) => q.treatment === 'discount_allowed').map((q) => q.amount);
    const priced = priceDocument(this.deps, {
      lines: lines.value,
      billDiscount,
      extraDiscounts: discounts,
      placeOfSupplyStateCode: pos.value,
      reverseCharge: false,
      settings: settings.value,
      roundTotal: true,
    });
    if (!priced.ok) return priced;
    const tenders: TenderInput[] = [];
    for (const t of v.tenders) {
      const amount = moneyIn(t.amount, currency);
      if (!amount.ok) return amount;
      const tendered = t.tendered ? moneyIn(t.tendered, currency) : null;
      if (tendered !== null && !tendered.ok) return tendered;
      tenders.push({ method: t.method, amount: amount.value, tendered: tendered?.value ?? null, reference: orNull(t.reference) });
    }
    const voucherTotal = Money.sum(
      quotes.filter((q) => q.treatment === 'promotional_expense').map((q) => q.amount),
      currency,
    );
    const plan = planTenders({
      grandTotal: priced.value.totals.grandTotal,
      tenders,
      voucherTotal,
      hasCustomer: buyer.value.customerId !== null,
    });
    if (!plan.ok) return plan;
    const applied = await this.reserve(org, invoiceId, quotes, buyer.value.customerId, v.idempotencyKey);
    if (!applied.ok) return applied;
    const invoice = Invoice.createDraft({
      id: invoiceId,
      organizationId: org,
      branchId: asId<'BranchId'>(v.branchId),
      customerId: buyer.value.customerId,
      customer: buyer.value.customer,
      placeOfSupplyStateCode: pos.value,
      supplierStateCode: settings.value.supplierStateCode ?? pos.value,
      reverseCharge: false,
      roundingPolicy: settings.value.roundingPolicy,
      priced: priced.value,
      billDiscount,
      paymentTermsDays: 0,
      notes: orNull(v.notes),
      terms: settings.value.terms,
      appliedRewards: [...discountRewards(applied.value), ...tenderRewards(applied.value)],
      currency,
      isProforma: false,
      source: { type: 'pos', id: null, period: null },
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!invoice.ok) {
      await this.release(org, invoiceId, applied.value, invoice.error.code);
      return invoice;
    }
    return ok({ invoice: invoice.value, tenders: [...plan.value.tenders] });
  }

  /** Reserves every code for this invoice; on the first failure releases what was reserved. */
  private async reserve(
    org: OrganizationId,
    invoiceId: string,
    quotes: readonly RedemptionQuote[],
    customerId: CustomerId | null,
    key: string,
  ): Promise<Result<AppliedReward[], DomainError>> {
    const applied: AppliedReward[] = [];
    for (const quote of quotes) {
      const reserved = await this.deps.rewards.applyRedemption(quote, {
        organizationId: org,
        invoiceId,
        customerId,
        idempotencyKey: `${key}:${quote.code}`,
      });
      if (!reserved.ok) {
        await this.release(org, invoiceId, applied, reserved.error.code);
        return reserved;
      }
      applied.push(reserved.value);
    }
    return ok(applied);
  }

  private async release(org: OrganizationId, invoiceId: string, rewards: readonly AppliedReward[], reason: string): Promise<void> {
    for (const reward of rewards) {
      const released = await this.deps.rewards.release(reward, { organizationId: org, invoiceId, reason });
      if (!released.ok) {
        this.deps.logger.warn('sales.pos.release_failed', { code: reward.code, error: released.error.code });
      }
    }
  }
}
