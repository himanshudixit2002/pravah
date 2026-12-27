import { defineHandler, type EventHandler, type EventPayload } from '@pravah/events';
import { Money, asId, ok, type OrganizationId } from '@pravah/kernel';
import { type PurchaseRecord } from '../../domain/purchase';
import { type LineFact } from '../../domain/rules/types';
import { systemMeta } from '../access';
import { type RewardsDeps } from '../deps';
import { factsForPurchase } from '../evaluation/facts';
import { RewardEngine, type EngineDeps } from '../evaluation/reward-engine';

type InvoiceIssuedPayload = EventPayload<'InvoiceIssued'>;

function lineFact(line: InvoiceIssuedPayload['lines'][number]): LineFact {
  return {
    productId: line.productId,
    variantId: line.variantId,
    categoryId: line.categoryId,
    quantityScaled: BigInt(line.quantity.scaled),
    total: Money.fromJSON(line.total),
  };
}

export type InvoiceHandlerDeps = EngineDeps &
  Pick<RewardsDeps, 'invoices' | 'purchases' | 'customers' | 'redemptions' | 'clock'>;

/**
 * `InvoiceIssued` → `EvaluateInvoiceForRewards`: records the purchase in the ledger (the source of the
 * customer's history facts and of simulations), then, for invoices with a customer, evaluates every
 * active campaign in priority order with stacking and grants atomically (`rewards_grant` emits
 * `RewardGranted` and `VoucherIssued`). Idempotent: the ledger keys on the invoice and awards on the
 * invoice fingerprint. Payment methods come from sales (POS records payments with the issue).
 */
export function evaluateIssuedInvoiceHandler(deps: InvoiceHandlerDeps): EventHandler<'InvoiceIssued'> {
  const engine = new RewardEngine(deps);
  return defineHandler({
    name: 'rewards.evaluateInvoice',
    event: 'InvoiceIssued',
    async handle(event, context) {
      const p = event.payload;
      const currency = deps.config.currency;
      if (p.currency !== currency) {
        context.logger.info('rewards.invoice_currency_skipped', { invoiceId: p.invoiceId, currency: p.currency });
        return ok();
      }
      const org: OrganizationId = asId(p.organizationId);
      const snapshot = await deps.invoices.byId(org, p.invoiceId);
      if (!snapshot.ok) return snapshot;
      const purchase: PurchaseRecord = {
        organizationId: org,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoiceNumber,
        customerId: p.customerId === null ? null : asId(p.customerId),
        branchId: p.branchId,
        issuedAt: new Date(p.issuedAt),
        total: Money.fromJSON(p.grandTotal),
        lines: p.lines.map(lineFact),
        paymentMethods: snapshot.value?.paymentMethods ?? [],
        fingerprint: p.fingerprint,
        status: 'open',
      };
      const recorded = await deps.purchases.record(purchase);
      if (!recorded.ok) return recorded;
      if (purchase.customerId === null) return ok();
      const profile = await deps.customers.forCustomer(org, purchase.customerId);
      if (!profile.ok) return profile;
      // A merged customer resolves to the survivor (customers follows merged_into_id).
      const customerId = profile.value?.customerId ?? purchase.customerId;
      const prior = await deps.purchases.priorFacts(
        org,
        customerId,
        { issuedAt: purchase.issuedAt, invoiceId: purchase.invoiceId },
        currency,
      );
      if (!prior.ok) return prior;
      const outcome = await engine.run({
        organizationId: org,
        customerId,
        facts: factsForPurchase({ ...purchase, customerId }, prior.value, profile.value, currency, {
          kind: 'invoice',
          referralRole: null,
        }),
        source: { type: 'invoice', id: p.invoiceId, invoiceId: p.invoiceId, awardKey: p.fingerprint },
        campaignId: null,
        now: deps.clock.now(),
        meta: systemMeta(deps.clock, event.correlationId),
      });
      return outcome.ok ? ok() : outcome;
    },
  });
}

/**
 * `InvoiceIssued` → `FinalizeRedemptionsForInvoice`: consumes the checkout holds sales reserved for this
 * invoice (vouchers redeemed with `VoucherRedeemed`, coupon uses recorded with `CouponRedeemed`).
 */
export function finalizeRedemptionsHandler(deps: Pick<RewardsDeps, 'redemptions' | 'clock'>): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: 'rewards.finalizeRedemptions',
    event: 'InvoiceIssued',
    async handle(event) {
      const p = event.payload;
      const done = await deps.redemptions.finalize(asId(p.organizationId), p.invoiceId, systemMeta(deps.clock, event.correlationId));
      return done.ok ? ok() : done;
    },
  });
}

/** `InvoicePaymentRecorded` → the ledger learns how the purchase was paid (simulation facts). */
export function recordPaymentMethodHandler(deps: Pick<RewardsDeps, 'purchases'>): EventHandler<'InvoicePaymentRecorded'> {
  return defineHandler({
    name: 'rewards.recordPaymentMethod',
    event: 'InvoicePaymentRecorded',
    async handle(event) {
      const p = event.payload;
      const done = await deps.purchases.addPaymentMethod(asId(p.organizationId), p.invoiceId, p.method);
      return done.ok ? ok() : done;
    },
  });
}
