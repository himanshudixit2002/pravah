import {
  InvoiceFingerprint,
  verifyQr,
  type AppliedReward,
  type CartFacts,
  type InvoiceFacts,
  type InvoiceLookup as SalesInvoiceLookupPort,
  type QrSigner,
  type RedemptionQuote,
  type RedemptionRejection,
  type RewardsRedemptionPort,
  type ValidateCodeResult,
} from '@pravah/sales';
import {
  Money,
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import {
  type InvoiceFingerprinter,
  type InvoiceLookup,
  type InvoiceQrVerifier,
  type InvoiceSnapshot,
} from '../../domain/ports';
import { type RedemptionReason } from '../../domain/redemption';
import { type RewardsModule } from '../../application/module';

/** Rewards' reasons mapped onto the nine rejections sales understands. */
const REJECTION: Readonly<Record<RedemptionReason, RedemptionRejection>> = {
  CODE_NOT_FOUND: 'CODE_NOT_FOUND',
  EXPIRED: 'EXPIRED',
  ALREADY_REDEEMED: 'ALREADY_REDEEMED',
  NOT_FOR_CUSTOMER: 'NOT_FOR_CUSTOMER',
  CAMPAIGN_INACTIVE: 'CAMPAIGN_INACTIVE',
  MIN_SPEND_NOT_MET: 'MIN_SPEND_NOT_MET',
  BRANCH_NOT_ELIGIBLE: 'BRANCH_NOT_ELIGIBLE',
  STACKING_NOT_ALLOWED: 'STACKING_NOT_ALLOWED',
  DAILY_LIMIT_REACHED: 'DAILY_LIMIT_REACHED',
  CODE_RESERVED: 'ALREADY_REDEEMED',
  REVOKED: 'EXPIRED',
  USAGE_LIMIT_REACHED: 'ALREADY_REDEEMED',
  PER_CUSTOMER_LIMIT_REACHED: 'ALREADY_REDEEMED',
  BUDGET_EXHAUSTED: 'CAMPAIGN_INACTIVE',
  NOT_APPLICABLE: 'MIN_SPEND_NOT_MET',
  CUSTOMER_REQUIRED: 'NOT_FOR_CUSTOMER',
  ROUTE_MISMATCH: 'CAMPAIGN_INACTIVE',
};

type RedemptionUseCases = Pick<RewardsModule['useCases'], 'validateCode' | 'holdQuotedReward' | 'releaseReservation'>;

/**
 * Rewards' implementation of sales' `RewardsRedemptionPort` (POS and checkout): `validateCode` quotes a
 * coupon or voucher for the cart, `applyRedemption` holds it for the invoice being built (idempotent
 * per key), `release` frees it when the checkout fails; `InvoiceIssued` then finalises the hold.
 * `contextFor` supplies the caller's `ActorContext` (the request's, or a service context).
 */
export class SalesRedemptionAdapter implements RewardsRedemptionPort {
  constructor(
    private readonly useCases: RedemptionUseCases,
    private readonly contextFor: (organizationId: OrganizationId) => ActorContext,
  ) {}

  async validateCode(code: string, cart: CartFacts): AsyncResult<ValidateCodeResult> {
    const checked = await this.useCases.validateCode.execute(
      {
        code,
        route: 'cart',
        cart: {
          total: cart.cartTotal.toJSON(),
          branchId: cart.branchId,
          customerId: cart.customerId,
          lines: cart.lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            categoryId: l.categoryId,
            quantityScaled: l.quantity.scaled.toString(),
            total: l.net.toJSON(),
          })),
        },
      },
      this.contextFor(cart.organizationId),
    );
    if (!checked.ok) return checked;
    const v = checked.value;
    const first = v.reasons[0];
    if (!v.valid || v.kind === null || v.amount === null || v.treatment === null) {
      return ok({ valid: false, reason: first === undefined ? 'CODE_NOT_FOUND' : REJECTION[first] });
    }
    return ok({
      valid: true,
      quote: {
        code: v.code,
        kind: v.kind,
        campaignId: v.campaignId,
        amount: Money.fromJSON(v.amount),
        treatment: v.treatment,
      },
    });
  }

  async applyRedemption(
    quote: RedemptionQuote,
    context: { organizationId: OrganizationId; invoiceId: string; customerId: CustomerId | null; idempotencyKey: string },
  ): AsyncResult<AppliedReward> {
    const held = await this.useCases.holdQuotedReward.execute(
      {
        code: quote.code,
        invoiceId: context.invoiceId,
        idempotencyKey: context.idempotencyKey,
        customerId: context.customerId,
        branchId: null,
        amount: quote.amount,
        treatment: quote.treatment,
      },
      this.contextFor(context.organizationId),
    );
    if (!held.ok) return held;
    return ok({ ...quote, reservationId: held.value.reservationId });
  }

  async release(
    reward: AppliedReward,
    context: { organizationId: OrganizationId; invoiceId: string; reason: string },
  ): AsyncResult<void> {
    const released = await this.useCases.releaseReservation.execute(
      { reservationId: reward.reservationId },
      this.contextFor(context.organizationId),
    );
    return released.ok ? ok() : err(released.error);
  }
}

function snapshotOf(facts: InvoiceFacts | null): InvoiceSnapshot | null {
  if (facts === null) return null;
  const { issuedAt, number, fingerprint } = facts;
  if (issuedAt === null || number === null || fingerprint === null) return null;
  return {
    id: facts.invoiceId,
    organizationId: facts.organizationId,
    number,
    customerId: facts.customerId,
    branchId: facts.branchId,
    issuedAt,
    voided: facts.status === 'void',
    grandTotal: facts.grandTotal,
    fingerprint,
    lines: facts.lines.map((l) => ({
      productId: l.productId,
      variantId: l.variantId,
      categoryId: l.categoryId,
      quantityScaled: l.quantity.scaled,
      total: l.total,
    })),
    // Sales' invoice facts carry no payment methods: rewards learns them from InvoicePaymentRecorded.
    paymentMethods: [],
  };
}

/** Invoice look-ups over sales' `InvoiceLookup` (issued invoices only; drafts read as absent). */
export class SalesInvoiceLookup implements InvoiceLookup {
  constructor(private readonly sales: SalesInvoiceLookupPort) {}

  async byId(organizationId: OrganizationId, invoiceId: string): AsyncResult<InvoiceSnapshot | null> {
    const found = await this.sales.findById(organizationId, invoiceId);
    return found.ok ? ok(snapshotOf(found.value)) : found;
  }

  async byNumber(organizationId: OrganizationId, invoiceNumber: string): AsyncResult<InvoiceSnapshot | null> {
    const found = await this.sales.findByNumber(organizationId, invoiceNumber);
    return found.ok ? ok(snapshotOf(found.value)) : found;
  }
}

/** Verifies a scanned invoice QR with sales' signer (HMAC over the canonical claims). */
export class SalesInvoiceQrVerifier implements InvoiceQrVerifier {
  constructor(private readonly signer: QrSigner) {}

  async verify(payload: string): AsyncResult<{ organizationId: OrganizationId; invoiceId: string } | null> {
    const verified = await verifyQr(this.signer, payload);
    if (!verified.ok) return ok(null);
    return ok({ organizationId: asId(verified.value.claims.organizationId), invoiceId: verified.value.claims.invoiceId });
  }
}

/** The sales fingerprint algorithm itself (`InvoiceFingerprint` from `@pravah/sales`). */
export class SalesInvoiceFingerprinter implements InvoiceFingerprinter {
  fingerprint(input: {
    readonly organizationId: OrganizationId;
    readonly invoiceNumber: string;
    readonly grandTotal: Money;
    readonly issuedOn: string;
  }): Promise<string> {
    return Promise.resolve(
      InvoiceFingerprint.compute({
        organizationId: input.organizationId,
        invoiceNumber: input.invoiceNumber,
        grandTotal: input.grandTotal,
        issueDate: input.issuedOn,
      }),
    );
  }
}
