import {
  Money,
  Percentage,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { SalesErrors } from '../domain/errors';
import {
  type CartFacts,
  type DocumentShareSender,
  type EInvoicingPort,
  type EWayBillPort,
  type RewardsRedemptionPort,
  type ShareMessage,
  type ValidateCodeResult,
} from '../domain/ports';
import { type InvoiceFacts } from '../domain/read-models';
import {
  type AppliedReward,
  type RedemptionKind,
  type RedemptionQuote,
  type RedemptionTreatment,
} from '../domain/redemption';

export interface MockCode {
  readonly kind: RedemptionKind;
  readonly campaignId: string | null;
  readonly treatment: RedemptionTreatment;
  /** Percentage (basis points) of the cart, optionally capped, or a flat amount. */
  readonly percentBasisPoints?: number | undefined;
  readonly flat?: Money | undefined;
  readonly cap?: Money | undefined;
  readonly minSpend?: Money | undefined;
  readonly customerId?: CustomerId | undefined;
}

/**
 * Stand-in for rewards until wave 3 (`SalesRedemptionAdapter` replaces it). Codes are registered
 * by tests and demos; a code is reserved by `applyRedemption`, released by `release`, and marked
 * redeemed by `finalize` (what rewards does on `InvoiceIssued`).
 */
export class MockRewardsRedemption implements RewardsRedemptionPort {
  private readonly codes = new Map<string, MockCode>();
  readonly reserved = new Map<string, AppliedReward & { invoiceId: string }>();
  readonly redeemed = new Set<string>();
  readonly released: string[] = [];

  register(code: string, definition: MockCode): void {
    this.codes.set(code.toUpperCase(), definition);
  }

  finalize(code: string): void {
    this.redeemed.add(code.toUpperCase());
    this.reserved.delete(code.toUpperCase());
  }

  validateCode(code: string, cart: CartFacts): AsyncResult<ValidateCodeResult> {
    const key = code.trim().toUpperCase();
    const def = this.codes.get(key);
    const reject = (reason: Extract<ValidateCodeResult, { valid: false }>['reason']) =>
      Promise.resolve(ok<ValidateCodeResult>({ valid: false, reason }));
    if (def === undefined) return reject('CODE_NOT_FOUND');
    if (this.redeemed.has(key) || this.reserved.has(key)) return reject('ALREADY_REDEEMED');
    if (def.customerId !== undefined && def.customerId !== cart.customerId) return reject('NOT_FOR_CUSTOMER');
    if (def.minSpend !== undefined && cart.cartTotal.lessThan(def.minSpend)) return reject('MIN_SPEND_NOT_MET');
    let amount =
      def.flat ?? cart.cartTotal.percentage(Percentage.fromBasisPoints(def.percentBasisPoints ?? 0));
    if (def.cap !== undefined) amount = Money.min(amount, def.cap);
    amount = Money.min(amount, cart.cartTotal);
    const quote: RedemptionQuote = { code: key, kind: def.kind, campaignId: def.campaignId, amount, treatment: def.treatment };
    return Promise.resolve(ok<ValidateCodeResult>({ valid: true, quote }));
  }

  applyRedemption(
    quote: RedemptionQuote,
    context: { organizationId: OrganizationId; invoiceId: string; customerId: CustomerId | null; idempotencyKey: string },
  ): AsyncResult<AppliedReward> {
    const existing = this.reserved.get(quote.code);
    if (existing !== undefined) {
      return Promise.resolve(
        existing.invoiceId === context.invoiceId
          ? ok(existing)
          : err(SalesErrors.RedemptionRejected({ code: quote.code, reason: 'ALREADY_REDEEMED' })),
      );
    }
    const applied = { ...quote, reservationId: `res:${context.idempotencyKey}` };
    this.reserved.set(quote.code, { ...applied, invoiceId: context.invoiceId });
    return Promise.resolve(ok(applied));
  }

  release(reward: AppliedReward, _context: { organizationId: OrganizationId; invoiceId: string; reason: string }): AsyncResult<void> {
    this.reserved.delete(reward.code);
    this.released.push(reward.code);
    return Promise.resolve(ok());
  }
}

/**
 * Records every share instead of sending it. Real email/SMS adapters come with the notifications
 * providers; WhatsApp Business messaging is designed now, built later. TODO(later-whatsapp)
 */
export class MockDocumentShareSender implements DocumentShareSender {
  readonly sent: ShareMessage[] = [];

  send(message: ShareMessage): AsyncResult<{ messageId: string }> {
    this.sent.push(message);
    return Promise.resolve(ok({ messageId: `mock-${this.sent.length}` }));
  }
}

/**
 * GST e-invoicing (IRN from the invoice registration portal) is designed now, built later: the mock
 * returns a deterministic IRN so flows that will need it can be exercised. TODO(later-einvoicing)
 */
export class MockEInvoicing implements EInvoicingPort {
  register(invoice: InvoiceFacts): AsyncResult<{ irn: string; acknowledgementNumber: string; signedQr: string }> {
    const irn = (invoice.fingerprint ?? invoice.invoiceId.replace(/-/g, '')).slice(0, 64);
    return Promise.resolve(ok({ irn, acknowledgementNumber: `ACK-${invoice.number ?? invoice.invoiceId}`, signedQr: `mock-irn:${irn}` }));
  }
}

/** E-way bills for goods in transit: designed now, built later. TODO(later-eway-bill) */
export class MockEWayBill implements EWayBillPort {
  generate(input: { invoice: InvoiceFacts; vehicleNumber: string | null; distanceKm: number }): AsyncResult<{ ewayBillNumber: string; validUntil: Date }> {
    const days = Math.max(1, Math.ceil(input.distanceKm / 200));
    const issued = input.invoice.issuedAt ?? new Date(0);
    return Promise.resolve(
      ok({ ewayBillNumber: `EWB-${input.invoice.number ?? input.invoice.invoiceId}`, validUntil: new Date(issued.getTime() + days * 86_400_000) }),
    );
  }
}
