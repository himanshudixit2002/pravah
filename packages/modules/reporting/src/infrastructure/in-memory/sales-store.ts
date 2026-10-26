import {
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type DomainError,
  type OrganizationId,
} from '@pravah/kernel';
import { ReportingErrors } from '../../domain/errors';
import { type DailySalesDelta } from '../../domain/measures';
import { applyOrderChange, orderPlacementMeasures, type OrderChange } from '../../domain/orders';
import { PLATFORM_CURRENCY } from '../../domain/platform';
import { type ApplyOutcome, type SalesProjectionStore } from '../../domain/ports';
import {
  adjustmentMeasures,
  invoiceContribution,
  invoiceStub,
  isCounted,
  settlesInvoice,
  type DocumentType,
  type InvoiceContribution,
  type InvoiceFactInput,
  type SalesAdjustmentInput,
} from '../../domain/sales';
import { type AdjustmentRow, type InMemoryReportingDatabase } from './database';

const AGGREGATE = { invoice: 'invoice', adjustment: 'sales_adjustment', order: 'order' } as const;

function foreign(organizationId: OrganizationId, documentId: string): DomainError {
  return ReportingErrors.EventInvalid({
    reason: 'document of another organization',
    organizationId,
    documentId,
  });
}

/**
 * Mirrors `reporting_apply_invoice_issued`, `reporting_apply_invoice_voided`,
 * `reporting_apply_daily_sales` and `reporting_apply_order`: every method checks first and
 * mutates last, so it is atomic like the SQL function, and dedupes on (event id, aggregate).
 */
export class InMemorySalesProjectionStore implements SalesProjectionStore {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  applyInvoiceIssued(eventId: string, fact: InvoiceFactInput): AsyncResult<ApplyOutcome> {
    return Promise.resolve(this.issue(eventId, fact));
  }

  applyInvoiceVoided(
    eventId: string,
    organizationId: OrganizationId,
    invoiceId: string,
  ): AsyncResult<ApplyOutcome> {
    return Promise.resolve(this.void(eventId, organizationId, invoiceId));
  }

  applySalesAdjustment(
    eventId: string,
    adjustment: SalesAdjustmentInput,
  ): AsyncResult<ApplyOutcome> {
    return Promise.resolve(this.adjust(eventId, adjustment));
  }

  applyOrder(eventId: string, change: OrderChange): AsyncResult<ApplyOutcome> {
    return Promise.resolve(this.order(eventId, change));
  }

  private issue(eventId: string, fact: InvoiceFactInput) {
    if (this.db.wasApplied(eventId, AGGREGATE.invoice)) return ok('duplicate' as const);
    const existing = this.db.invoiceFacts.get(fact.invoiceId);
    if (existing !== undefined && existing.organizationId !== fact.organizationId) {
      return err(foreign(fact.organizationId, fact.invoiceId));
    }
    if (existing?.issue != null) {
      // Issued once already under another event id: the first issue stands.
      this.db.markApplied(eventId, AGGREGATE.invoice);
      return ok('applied' as const);
    }
    const next = { ...(existing ?? invoiceStub(fact.organizationId, fact.invoiceId)), issue: fact };
    const contribution = isCounted(next) ? invoiceContribution(fact, 1) : null;
    const moves = this.rehoming('invoice', fact.invoiceId, fact.branchId);
    const problem = this.db.checkDailyCurrencies([
      ...(contribution === null ? [] : [contribution.daily]),
      ...moves.flatMap((move) => move.deltas),
    ]);
    if (problem !== null) return err(problem);
    this.db.markApplied(eventId, AGGREGATE.invoice);
    this.db.invoiceFacts.set(fact.invoiceId, next);
    if (contribution !== null) this.addContribution(contribution);
    this.db.recordActivity(fact.day, fact.organizationId);
    this.commitMoves(moves);
    return ok('applied' as const);
  }

  private void(eventId: string, organizationId: OrganizationId, invoiceId: string) {
    if (this.db.wasApplied(eventId, AGGREGATE.invoice)) return ok('duplicate' as const);
    const existing = this.db.invoiceFacts.get(invoiceId);
    if (existing !== undefined && existing.organizationId !== organizationId) {
      return err(foreign(organizationId, invoiceId));
    }
    const base = existing ?? invoiceStub(organizationId, invoiceId);
    const contribution =
      isCounted(base) && base.issue !== null ? invoiceContribution(base.issue, -1) : null;
    this.db.markApplied(eventId, AGGREGATE.invoice);
    this.db.invoiceFacts.set(invoiceId, { ...base, voided: true });
    if (contribution !== null) this.addContribution(contribution);
    return ok('applied' as const);
  }

  private adjust(eventId: string, adjustment: SalesAdjustmentInput) {
    if (this.db.wasApplied(eventId, AGGREGATE.adjustment)) return ok('duplicate' as const);
    const resolution = this.resolveBranch(adjustment);
    if (!resolution.ok) return resolution;
    const { branchId, resolved } = resolution.value;
    const delta: DailySalesDelta = {
      organizationId: adjustment.organizationId,
      branchId,
      day: adjustment.day,
      currency: adjustment.currency,
      measures: adjustmentMeasures(adjustment),
    };
    const problem = this.db.checkDailyCurrencies([delta]);
    if (problem !== null) return err(problem);
    this.db.markApplied(eventId, AGGREGATE.adjustment);
    this.db.adjustments.set(eventId, {
      ...adjustment,
      eventId,
      branchId,
      branchResolved: resolved,
    });
    this.db.addDaily(delta);
    if (settlesInvoice(adjustment) && adjustment.documentId !== null) {
      const fact =
        this.db.invoiceFacts.get(adjustment.documentId) ??
        invoiceStub(adjustment.organizationId, adjustment.documentId);
      this.db.invoiceFacts.set(adjustment.documentId, {
        ...fact,
        settled: fact.settled + adjustment.amount,
      });
    }
    return ok('applied' as const);
  }

  private order(eventId: string, change: OrderChange) {
    if (this.db.wasApplied(eventId, AGGREGATE.order)) return ok('duplicate' as const);
    const existing = this.db.orders.get(change.orderId);
    if (existing !== undefined && existing.organizationId !== change.organizationId) {
      return err(foreign(change.organizationId, change.orderId));
    }
    const { next, placementLearnt } = applyOrderChange(existing ?? null, change);
    const placement = placementLearnt ? next.placement : null;
    const placed: DailySalesDelta | null =
      placement === null
        ? null
        : {
            organizationId: change.organizationId,
            branchId: placement.branchId,
            day: placement.day,
            currency: placement.currency,
            measures: orderPlacementMeasures(placement),
          };
    const moves =
      placement === null ? [] : this.rehoming('order', change.orderId, placement.branchId);
    const problem = this.db.checkDailyCurrencies([
      ...(placed === null ? [] : [placed]),
      ...moves.flatMap((move) => move.deltas),
    ]);
    if (problem !== null) return err(problem);
    this.db.markApplied(eventId, AGGREGATE.order);
    this.db.orders.set(change.orderId, next);
    if (placed !== null) this.db.addDaily(placed);
    this.commitMoves(moves);
    return ok('applied' as const);
  }

  /** Where an adjustment lands now: its document's branch if known, else unassigned for now. */
  private resolveBranch(adjustment: SalesAdjustmentInput) {
    const { documentType, documentId, organizationId } = adjustment;
    if (documentType === null || documentId === null) {
      return ok({ branchId: null, resolved: true });
    }
    const document =
      documentType === 'invoice'
        ? this.db.invoiceFacts.get(documentId)
        : this.db.orders.get(documentId);
    if (document !== undefined && document.organizationId !== organizationId) {
      return err(foreign(organizationId, documentId));
    }
    const branch: { readonly branchId: BranchId | null } | null =
      document === undefined ? null : 'issue' in document ? document.issue : document.placement;
    return ok({ branchId: branch?.branchId ?? null, resolved: branch !== null });
  }

  /** Pending adjustments of a document move from "unassigned" to the branch just learnt. */
  private rehoming(documentType: DocumentType, documentId: string, branchId: BranchId | null) {
    const pending = [...this.db.adjustments.values()].filter(
      (row) =>
        !row.branchResolved && row.documentType === documentType && row.documentId === documentId,
    );
    return pending.map((row) => ({
      row,
      branchId,
      deltas:
        branchId === null
          ? []
          : [
              { ...this.deltaOf(row, null), measures: adjustmentMeasures(row, -1) },
              { ...this.deltaOf(row, branchId), measures: adjustmentMeasures(row, 1) },
            ],
    }));
  }

  private deltaOf(
    row: AdjustmentRow,
    branchId: BranchId | null,
  ): Omit<DailySalesDelta, 'measures'> {
    return { organizationId: row.organizationId, branchId, day: row.day, currency: row.currency };
  }

  private commitMoves(moves: ReturnType<InMemorySalesProjectionStore['rehoming']>): void {
    for (const move of moves) {
      for (const delta of move.deltas) this.db.addDaily(delta);
      this.db.adjustments.set(move.row.eventId, {
        ...move.row,
        branchId: move.branchId,
        branchResolved: true,
      });
    }
  }

  /** The contribution carries its sign (issue +, void -), so applying is always an addition. */
  private addContribution(contribution: InvoiceContribution): void {
    this.db.addDaily(contribution.daily);
    for (const product of contribution.products) this.db.addProduct(product);
    if (contribution.customer !== null) this.db.addCustomer(contribution.customer);
    const platform = contribution.platform;
    if (platform.currency !== PLATFORM_CURRENCY) return;
    const row = this.db.platformRow(platform.day);
    this.db.platformDays.set(platform.day, {
      ...row,
      invoices: row.invoices + platform.invoices,
      gmv: row.gmv + platform.gmv,
    });
  }
}
