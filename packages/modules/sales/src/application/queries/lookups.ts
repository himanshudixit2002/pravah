import {
  CommonErrors,
  asId,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PurchaseOwnership } from '../../domain/read-models';
import { type InvoiceFactsDto, type InvoiceOutstandingDto } from '../../contracts/dtos';
import {
  InvoiceIdInputSchema,
  InvoiceLookupInputSchema,
  VerifyPurchaseInputSchema,
  type InvoiceIdInput,
  type InvoiceLookupInput,
  type VerifyPurchaseInput,
} from '../../contracts/invoice-inputs';
import { PERMISSIONS, requireAnyMember, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { toFactsDto, toOutstandingDto } from '../dto';
import { parseInput } from '../support';

/**
 * Rewards and orders: an invoice's facts by id, by printed number (any separators or case) or by
 * fingerprint, within the context's organization. Null when nothing matches.
 */
export class GetInvoiceFactsQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoiceLookup'>) {}

  async execute(input: InvoiceLookupInput, ctx: ActorContext): AsyncResult<InvoiceFactsDto | null> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceLookupInputSchema, input);
    if (!parsed.ok) return parsed;
    const { invoiceId, number, fingerprint } = parsed.value;
    const found =
      invoiceId !== undefined
        ? await this.deps.invoiceLookup.findById(orgId.value, invoiceId)
        : number !== undefined
          ? await this.deps.invoiceLookup.findByNumber(orgId.value, number)
          : await this.deps.invoiceLookup.findByFingerprint(orgId.value, fingerprint ?? '');
    if (!found.ok) return found;
    return ok(found.value === null ? null : toFactsDto(found.value));
  }
}

/** Payments: what is still due, for a payment link (`invoice.view` or `payment.record`). */
export class GetInvoiceOutstandingQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'outstandingLookup'>) {}

  async execute(input: InvoiceIdInput, ctx: ActorContext): AsyncResult<InvoiceOutstandingDto> {
    const orgId = requireAnyMember(ctx, [PERMISSIONS.view, PERMISSIONS.payment]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.outstandingLookup.outstanding(orgId.value, parsed.value.invoiceId);
    if (!found.ok) return found;
    if (found.value === null) return err(CommonErrors.NotFound({ invoiceId: parsed.value.invoiceId }));
    return ok(toOutstandingDto(found.value));
  }
}

/**
 * Reviews' verified-purchase check for the signed-in user: the invoice exists, is issued, and its
 * customer row is linked to this user. Null otherwise (never says why, to leak nothing).
 */
export class VerifyPurchaseQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'ownershipLookup'>) {}

  async execute(input: VerifyPurchaseInput, ctx: ActorContext): AsyncResult<PurchaseOwnership | null> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(VerifyPurchaseInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.ownershipLookup.purchaseOf(
      actor.value,
      asId<'OrganizationId'>(parsed.value.organizationId),
      parsed.value.invoiceId,
    );
    if (!found.ok) return found;
    const p = found.value;
    return ok(p === null || p.status === 'draft' || p.status === 'void' ? null : p);
  }
}
