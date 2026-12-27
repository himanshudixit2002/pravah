import {
  asId,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type ReviewerInvoiceLookup } from '../../domain/ports';
import { type ReviewerInvoice } from '../../domain/verified-purchase';

/** What sales' verified-purchase check answers (its `PurchaseOwnership`). */
export interface SalesPurchase {
  readonly invoiceId: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly status: string;
  readonly issuedAt: Date | null;
}

/**
 * Sales' `VerifyPurchaseQuery`, as far as this gateway uses it: for the signed-in user, the invoice
 * of a business if its customer record is linked to them and it is neither a draft nor void; `null`
 * otherwise (without saying why).
 */
export interface VerifyPurchaseSource {
  execute(
    input: { readonly organizationId: string; readonly invoiceId: string },
    ctx: ActorContext,
  ): AsyncResult<SalesPurchase | null>;
}

/**
 * The reviewer's invoice through the sales module's public query. Sales answers ownership, status
 * and issue date; it does not list the invoice's products, so `productIds` is `null` and the
 * product-line rule is decided by `reviews_post`, which reads `invoice_lines` itself.
 */
export class SalesReviewerInvoiceLookup implements ReviewerInvoiceLookup {
  constructor(private readonly verifyPurchase: VerifyPurchaseSource) {}

  async find(
    query: {
      readonly organizationId: OrganizationId;
      readonly invoiceId: string;
      readonly reviewerId: UserId;
    },
    ctx: ActorContext,
  ): AsyncResult<ReviewerInvoice | null> {
    // sales checks ownership for the context's actor; a different reviewer would be a wiring bug
    if (ctx.actorId !== query.reviewerId) return ok(null);
    const found = await this.verifyPurchase.execute(
      { organizationId: query.organizationId, invoiceId: query.invoiceId },
      ctx,
    );
    if (!found.ok) return found;
    const purchase = found.value;
    if (purchase === null) return ok(null);
    return ok({
      invoiceId: purchase.invoiceId.toLowerCase(),
      organizationId: purchase.organizationId,
      customerId: asId<'CustomerId'>(purchase.customerId),
      status: purchase.status,
      // sales never issues a proforma (it stays a draft, which the query already leaves out)
      isProforma: false,
      issuedAt: purchase.issuedAt,
      productIds: null,
    });
  }
}
