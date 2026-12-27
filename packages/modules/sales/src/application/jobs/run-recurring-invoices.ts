import { asId, ensureRemaining, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { resolvePlaceOfSupply } from '../../domain/customer-snapshot';
import { localDate } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { Invoice } from '../../domain/invoice';
import { type RecurringInvoice } from '../../domain/recurring';
import { type JobReportDto } from '../../contracts/dtos';
import { JobInputSchema, type JobInput } from '../../contracts/document-inputs';
import { requireSystem } from '../access';
import { type SalesDeps } from '../deps';
import { loadBuyer, priceDocument } from '../document-builder';
import { parseInput, workerMeta } from '../support';

type Deps = Pick<
  SalesDeps,
  'recurring' | 'invoices' | 'settings' | 'customers' | 'tax' | 'ids' | 'entitlements' | 'clock'
>;

/**
 * The recurring-invoice job (pg_cron → Edge Function). For every schedule due today it raises the
 * run's invoice (re-priced with the rates in force), issues it when `autoIssue` is on, and moves
 * the schedule to its next date. Each step is idempotent: one invoice per (schedule, run date), the
 * issue key `recurring:<id>:<date>`, and the run is recorded only if it is still the next one, so
 * a crashed run is completed by the next.
 */
export class RunRecurringInvoicesJob {
  constructor(private readonly deps: Deps) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReportDto> {
    const allowed = requireSystem(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf ? new Date(parsed.value.asOf) : this.deps.clock.now();
    const due = await this.deps.recurring.listDue(localDate(asOf), parsed.value.limit);
    if (!due.ok) return due;
    const failed: JobReportDto['failed'] = [];
    for (const schedule of due.value) {
      const ran = await this.runOne(schedule, ctx.correlationId);
      if (!ran.ok) failed.push({ id: schedule.id, code: ran.error.code });
    }
    return ok({ processed: due.value.length, succeeded: due.value.length - failed.length, failed });
  }

  private async runOne(schedule: RecurringInvoice, correlationId: string): AsyncResult<void> {
    const r = schedule.snapshot();
    const runOn = r.nextRunOn;
    if (runOn === null) return err(SalesErrors.ScheduleInvalid({ reason: 'no next run' }));
    const meta = workerMeta(this.deps.clock, correlationId);
    const existing = await this.deps.invoices.findBySource(r.organizationId, 'recurring', r.id, runOn);
    if (!existing.ok) return existing;
    let invoice = existing.value;
    if (invoice === null) {
      const settings = await this.deps.settings.get(r.organizationId);
      if (!settings.ok) return settings;
      const buyer = await loadBuyer(this.deps, r.organizationId, r.template.customerId);
      if (!buyer.ok) return buyer;
      const pos = resolvePlaceOfSupply(r.template.placeOfSupplyStateCode, buyer.value.customer, settings.value.supplierStateCode);
      if (!pos.ok) return pos;
      const priced = priceDocument(this.deps, {
        lines: r.template.lines.map((l) => ({ ...l, id: this.deps.ids.next() })),
        billDiscount: r.template.billDiscount,
        extraDiscounts: [],
        placeOfSupplyStateCode: pos.value,
        reverseCharge: r.template.reverseCharge,
        settings: settings.value,
        roundTotal: true,
      });
      if (!priced.ok) return priced;
      const draft = Invoice.createDraft({
        id: asId<'InvoiceId'>(this.deps.ids.next()),
        organizationId: r.organizationId,
        branchId: r.template.branchId,
        customerId: buyer.value.customerId,
        customer: buyer.value.customer,
        placeOfSupplyStateCode: pos.value,
        supplierStateCode: settings.value.supplierStateCode ?? pos.value,
        reverseCharge: r.template.reverseCharge,
        roundingPolicy: settings.value.roundingPolicy,
        priced: priced.value,
        billDiscount: r.template.billDiscount,
        paymentTermsDays: r.template.paymentTermsDays,
        notes: r.template.notes,
        terms: r.template.terms ?? settings.value.terms,
        appliedRewards: [],
        currency: settings.value.currency,
        isProforma: false,
        source: { type: 'recurring', id: r.id, period: runOn },
        now: meta.now,
        actorId: null,
      });
      if (!draft.ok) return draft;
      const saved = await this.deps.invoices.saveDraft(draft.value, null, meta);
      if (!saved.ok) return saved;
      invoice = saved.value;
    }
    if (r.autoIssue && invoice.status === 'draft') {
      const remaining = await ensureRemaining(this.deps.entitlements, r.organizationId, 'invoices_per_month');
      if (!remaining.ok) return remaining;
      const issued = await this.deps.invoices.issue(
        { organizationId: r.organizationId, invoiceId: invoice.id, idempotencyKey: `recurring:${r.id}:${runOn}` },
        meta,
      );
      if (!issued.ok) return issued;
    }
    const recorded = await this.deps.recurring.recordRun(r.organizationId, r.id, runOn, invoice.id, meta);
    return recorded.ok ? ok() : recorded;
  }
}
