import { Quantity, asId, ok, type ActorContext, type AsyncResult, type Money } from '@pravah/kernel';
import { localDate } from '../../domain/dates';
import { Invoice } from '../../domain/invoice';
import { lateFeeFor } from '../../domain/late-fee';
import { type ReminderCandidate } from '../../domain/read-models';
import { type JobReportDto } from '../../contracts/dtos';
import { JobInputSchema, type JobInput } from '../../contracts/document-inputs';
import { requireSystem } from '../access';
import { type SalesDeps } from '../deps';
import { priceDocument } from '../document-builder';
import { parseInput, workerMeta } from '../support';

/**
 * Optional late fees (organization setting `paymentTerms.lateFeeBasisPoints`; off when null): for
 * each overdue invoice, once per month, a draft invoice "Late payment fee on <number>" at the set
 * percentage of the outstanding amount, taxed at the original invoice's main rate (interest for
 * late payment follows the supply, CGST Act s.15(2)(d)). Drafts are left for the business to
 * review and issue; one per invoice and month (source `late_fee`, period `YYYY-MM`).
 */
export class ApplyLateFeesJob {
  constructor(private readonly deps: Pick<SalesDeps, 'invoices' | 'settings' | 'tax' | 'ids' | 'clock'>) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReportDto> {
    const allowed = requireSystem(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf ? new Date(parsed.value.asOf) : this.deps.clock.now();
    const candidates = await this.deps.invoices.reminderCandidates(asOf, 0, parsed.value.limit);
    if (!candidates.ok) return candidates;
    const failed: JobReportDto['failed'] = [];
    let created = 0;
    for (const c of candidates.value) {
      if (c.status !== 'overdue') continue;
      const made = await this.charge(c, asOf, ctx.correlationId);
      if (!made.ok) failed.push({ id: c.invoiceId, code: made.error.code });
      else if (made.value) created += 1;
    }
    return ok({ processed: candidates.value.length, succeeded: created, failed });
  }

  private async charge(c: ReminderCandidate, asOf: Date, correlationId: string): AsyncResult<boolean> {
    const settings = await this.deps.settings.get(c.organizationId);
    if (!settings.ok) return settings;
    const fee = lateFeeFor({
      outstanding: c.outstanding,
      basisPointsPerMonth: settings.value.lateFeeBasisPoints,
      dueOn: localDate(c.dueAt, c.timezone),
      asOn: localDate(asOf, c.timezone),
    });
    if (fee === null) return ok(false);
    const existing = await this.deps.invoices.findBySource(c.organizationId, 'late_fee', c.invoiceId, fee.period);
    if (!existing.ok) return existing;
    if (existing.value !== null) return ok(false);
    const original = await this.deps.invoices.findById(c.organizationId, asId(c.invoiceId));
    if (!original.ok) return original;
    if (original.value === null) return ok(false);
    const o = original.value.snapshot();
    const main = [...o.lines].sort((a, b) => b.taxable.compare(a.taxable))[0];
    const amount: Money = fee.amount;
    const priced = priceDocument(this.deps, {
      lines: [
        {
          id: this.deps.ids.next(),
          productId: null,
          variantId: null,
          categoryId: null,
          description: `Late payment fee on ${c.number} (${fee.period}, ${fee.daysOverdue} days overdue)`,
          hsnSac: null,
          quantity: Quantity.of(1, 'unit'),
          unitPrice: amount,
          priceIncludesTax: false,
          discount: null,
          taxRateBasisPoints: main?.supplyType === 'taxable' ? main.taxRateBasisPoints : 0n,
          cessBasisPoints: 0n,
          supplyType: main?.supplyType ?? 'taxable',
          snapshot: null,
          batchId: null,
        },
      ],
      billDiscount: null,
      extraDiscounts: [],
      placeOfSupplyStateCode: o.placeOfSupplyStateCode,
      reverseCharge: o.reverseCharge,
      settings: settings.value,
      roundTotal: true,
    });
    if (!priced.ok) return priced;
    const meta = workerMeta(this.deps.clock, correlationId);
    const draft = Invoice.createDraft({
      id: asId<'InvoiceId'>(this.deps.ids.next()),
      organizationId: o.organizationId,
      branchId: o.branchId,
      customerId: o.customerId,
      customer: o.customer,
      placeOfSupplyStateCode: o.placeOfSupplyStateCode,
      supplierStateCode: o.supplierStateCode,
      reverseCharge: o.reverseCharge,
      roundingPolicy: settings.value.roundingPolicy,
      priced: priced.value,
      billDiscount: null,
      paymentTermsDays: settings.value.defaultDueDays,
      notes: null,
      terms: settings.value.terms,
      appliedRewards: [],
      currency: o.currency,
      isProforma: false,
      source: { type: 'late_fee', id: o.id, period: fee.period },
      now: meta.now,
      actorId: null,
    });
    if (!draft.ok) return draft;
    const saved = await this.deps.invoices.saveDraft(draft.value, null, meta);
    return saved.ok ? ok(true) : saved;
  }
}
