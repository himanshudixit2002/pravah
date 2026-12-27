import {
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type CommercialContent } from '../domain/commercial';
import { SalesErrors } from '../domain/errors';
import { Invoice, type InvoiceSourceType } from '../domain/invoice';
import { type WriteMeta } from '../domain/ports';
import { type InvoiceDto } from '../contracts/dtos';
import { ConvertToInvoiceInputSchema, type ConvertToInvoiceInput } from '../contracts/invoice-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { toInvoiceDto } from './dto';
import { parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'invoices' | 'quotations' | 'salesOrders' | 'settings' | 'ids'>;
type Source = { content: CommercialContent; currency: string; version: number; terms: number | null };

/**
 * Turns an accepted quotation, a confirmed sales order or a proforma into a draft tax invoice. The
 * lines and totals are copied, not re-priced, so the customer is billed what they agreed to. The
 * source is then marked (quotation converted, sales order fulfilled, proforma voided). Converting
 * twice returns the invoice made the first time.
 */
export class ConvertToInvoiceUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ConvertToInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ConvertToInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const { sourceType, sourceId } = parsed.value;
    const existing = await this.deps.invoices.findBySource(orgId.value, sourceType, sourceId, null);
    if (!existing.ok) return existing;
    const meta = writeMeta(ctx);
    let invoice = existing.value !== null && existing.value.status !== 'void' ? existing.value : null;
    if (invoice === null) {
      const source = await this.loadSource(orgId.value, sourceType, sourceId);
      if (!source.ok) return source;
      const branch = requireBranch(ctx, source.value.content.branchId);
      if (!branch.ok) return branch;
      const settings = await this.deps.settings.get(orgId.value);
      if (!settings.ok) return settings;
      const draft = Invoice.createDraft({
        ...source.value.content,
        id: asId<'InvoiceId'>(this.deps.ids.next()),
        organizationId: orgId.value,
        currency: source.value.currency,
        isProforma: false,
        source: { type: sourceType, id: sourceId, period: null },
        paymentTermsDays:
          parsed.value.paymentTermsDays === undefined
            ? (source.value.terms ?? settings.value.defaultDueDays)
            : parsed.value.paymentTermsDays,
        appliedRewards: [],
        now: ctx.clock.now(),
        actorId: ctx.actorId,
      });
      if (!draft.ok) return draft;
      const saved = await this.deps.invoices.saveDraft(draft.value, null, meta);
      if (!saved.ok) return saved;
      invoice = saved.value;
    }
    const marked = await this.markSource(orgId.value, sourceType, sourceId, invoice.id, meta);
    return marked.ok ? ok(toInvoiceDto(invoice)) : marked;
  }

  private async loadSource(org: OrganizationId, type: InvoiceSourceType, id: string): AsyncResult<Source> {
    if (type === 'quotation') {
      const q = await this.deps.quotations.findById(org, asId(id));
      if (!q.ok) return q;
      if (q.value === null) return err(SalesErrors.QuotationNotFound({ quotationId: id }));
      const p = q.value.snapshot();
      return p.status === 'accepted'
        ? ok({ content: p, currency: p.currency, version: p.version, terms: null })
        : err(SalesErrors.AlreadyConverted({ status: p.status, convertedTo: p.convertedTo }));
    }
    if (type === 'sales_order') {
      const so = await this.deps.salesOrders.findById(org, asId(id));
      if (!so.ok) return so;
      if (so.value === null) return err(SalesErrors.SalesOrderNotFound({ salesOrderId: id }));
      const p = so.value.snapshot();
      return p.status === 'confirmed'
        ? ok({ content: p, currency: p.currency, version: p.version, terms: null })
        : err(SalesErrors.AlreadyConverted({ status: p.status }));
    }
    const proforma = await this.deps.invoices.findById(org, asId(id));
    if (!proforma.ok) return proforma;
    const p = proforma.value?.snapshot();
    if (p === undefined || !p.isProforma) return err(SalesErrors.InvoiceNotFound({ invoiceId: id }));
    if (p.status !== 'draft') return err(SalesErrors.AlreadyConverted({ status: p.status }));
    return ok({ content: { ...p, priced: { lines: p.lines, totals: p.totals } }, currency: p.currency, version: p.version, terms: p.paymentTermsDays });
  }

  /** Idempotent: a source already marked for this invoice is left alone. */
  private async markSource(
    org: OrganizationId,
    type: InvoiceSourceType,
    id: string,
    invoiceId: string,
    meta: WriteMeta,
  ): Promise<Result<void, DomainError>> {
    if (type === 'quotation') {
      const q = await this.deps.quotations.findById(org, asId(id));
      if (!q.ok) return q;
      if (q.value === null || q.value.status === 'converted') return ok();
      const moved = await this.deps.quotations.transition(org, q.value.id, { event: 'convert', convertedType: 'invoice', convertedId: invoiceId }, q.value.version, meta);
      return moved.ok ? ok() : moved;
    }
    if (type === 'sales_order') {
      const so = await this.deps.salesOrders.findById(org, asId(id));
      if (!so.ok) return so;
      if (so.value === null || so.value.status !== 'confirmed') return ok();
      const moved = await this.deps.salesOrders.transition(org, so.value.id, { event: 'fulfil', invoiceId }, so.value.version, meta);
      return moved.ok ? ok() : moved;
    }
    const proforma = await this.deps.invoices.findById(org, asId(id));
    if (!proforma.ok) return proforma;
    if (proforma.value === null || proforma.value.status !== 'draft') return ok();
    const voided = await this.deps.invoices.void(
      { organizationId: org, invoiceId: proforma.value.id, reason: `Converted to invoice ${invoiceId}`, expectedVersion: proforma.value.version },
      meta,
    );
    return voided.ok ? ok() : voided;
  }
}
