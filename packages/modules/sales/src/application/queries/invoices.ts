import {
  asId,
  normalizePageRequest,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  type CreditNoteDto,
  type InvoiceDto,
  type InvoicePageDto,
  type PaymentDto,
} from '../../contracts/dtos';
import {
  InvoiceIdInputSchema,
  ListInvoicesInputSchema,
  ListMyInvoicesInputSchema,
  type InvoiceIdInput,
  type ListInvoicesInput,
  type ListMyInvoicesInput,
} from '../../contracts/invoice-inputs';
import { PERMISSIONS, requireBranch, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { toCreditNoteDto, toInvoiceDto, toInvoicePageDto, toPaymentDto } from '../dto';
import { loadInvoice } from '../invoice-support';
import { orNull, parseInput } from '../support';

/** One invoice with lines, totals, money and status (`invoice.view`, branch scoped). */
export class GetInvoiceQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: InvoiceIdInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    return invoice.ok ? ok(toInvoiceDto(invoice.value)) : invoice;
  }
}

/** Filtered, keyset-paged invoice list (newest first), limited to the member's branches. */
export class ListInvoicesQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: ListInvoicesInput, ctx: ActorContext): AsyncResult<InvoicePageDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListInvoicesInputSchema, input);
    if (!parsed.ok) return parsed;
    const q = parsed.value;
    const branchId = orNull(q.branchId);
    const branch = requireBranch(ctx, branchId);
    if (!branch.ok) return branch;
    const page = await this.deps.invoices.list({
      organizationId: orgId.value,
      statuses: orNull(q.statuses),
      customerId: q.customerId ? asId<'CustomerId'>(q.customerId) : null,
      branchId: branchId === null ? null : asId<'BranchId'>(branchId),
      branchScope: ctx.permissions === '*' ? null : ctx.branchIds,
      isProforma: orNull(q.isProforma),
      issuedFrom: q.issuedFrom ? new Date(q.issuedFrom) : null,
      issuedTo: q.issuedTo ? new Date(q.issuedTo) : null,
      search: orNull(q.search),
      page: normalizePageRequest({ limit: q.limit, cursor: q.cursor }),
    });
    return page.ok ? ok(toInvoicePageDto(page.value)) : page;
  }
}

/**
 * Customer side: invoices of every business whose customer row is linked to the signed-in user
 * (linking needs a verified phone or email: customers module). Drafts are never shown.
 */
export class ListMyInvoicesQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices'>) {}

  async execute(input: ListMyInvoicesInput, ctx: ActorContext): AsyncResult<InvoicePageDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ListMyInvoicesInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.invoices.listForUser(actor.value, {
      organizationId: parsed.value.organizationId ? asId<'OrganizationId'>(parsed.value.organizationId) : null,
      page: normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    });
    return page.ok ? ok(toInvoicePageDto(page.value)) : page;
  }
}

/** Payments and advance allocations recorded against an invoice. */
export class ListInvoicePaymentsQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'payments'>) {}

  async execute(input: InvoiceIdInput, ctx: ActorContext): AsyncResult<PaymentDto[]> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const payments = await this.deps.payments.listForInvoice(orgId.value, invoice.value.id);
    return payments.ok ? ok(payments.value.map(toPaymentDto)) : payments;
  }
}

/** Credit notes issued against an invoice. */
export class ListCreditNotesQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'creditNotes'>) {}

  async execute(input: InvoiceIdInput, ctx: ActorContext): AsyncResult<CreditNoteDto[]> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(InvoiceIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const invoice = await loadInvoice(this.deps.invoices, ctx, orgId.value, parsed.value.invoiceId);
    if (!invoice.ok) return invoice;
    const notes = await this.deps.creditNotes.listForInvoice(orgId.value, invoice.value.id);
    return notes.ok ? ok(notes.value.map(toCreditNoteDto)) : notes;
  }
}
