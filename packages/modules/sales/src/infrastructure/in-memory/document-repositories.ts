import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { DeliveryChallan, type ChallanProps } from '../../domain/challan';
import { fiscalYearLabel, localDate, type IsoDate } from '../../domain/dates';
import { SalesErrors } from '../../domain/errors';
import { type ChallanId, type QuotationId, type SalesOrderId } from '../../domain/ids';
import {
  type ChallanRepository,
  type QuotationRepository,
  type QuotationTransition,
  type SalesOrderRepository,
  type SalesOrderTransition,
  type WriteMeta,
} from '../../domain/ports';
import { Quotation, type QuotationProps } from '../../domain/quotation';
import { SalesOrder, type SalesOrderProps } from '../../domain/sales-order';
import { type SalesSeries } from '../../domain/settings';
import { type InMemorySalesStore } from './store';

interface Row {
  readonly id: string;
  readonly organizationId: string;
  readonly branchId: string | null;
  readonly createdAt: Date;
}

/** Newest first by (created_at, id) within an organization and branch scope. */
export function pageRows<T extends Row, D>(
  rows: Iterable<T>,
  org: OrganizationId,
  scope: readonly BranchId[] | null,
  page: PageRequest,
  wrap: (row: T) => D,
): Page<D> {
  const after = page.cursor === undefined ? null : decodeCursor<{ c: string; i: string }>(page.cursor);
  const sorted = [...rows]
    .filter((r) => r.organizationId === org && (scope === null || r.branchId === null || scope.some((b) => b === r.branchId)))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
    .filter((r) => after === null || r.createdAt.toISOString() < after.c || (r.createdAt.toISOString() === after.c && r.id < after.i));
  const kept = sorted.slice(0, page.limit);
  const last = kept[kept.length - 1];
  return {
    items: kept.map(wrap),
    nextCursor: sorted.length > page.limit && last !== undefined ? encodeCursor({ c: last.createdAt.toISOString(), i: last.id }) : null,
  };
}

function numberFor(store: InMemorySalesStore, org: string, series: SalesSeries, now: Date) {
  const settings = store.settingsOf(org);
  const issueDate = localDate(now, settings.timezone);
  const fiscalYear = fiscalYearLabel(issueDate, settings.fiscalStartMonth);
  return { number: store.nextNumber(org, series, fiscalYear), fiscalYear, issueDate };
}

const conflict = (record: string) => err(CommonErrors.Conflict({ record }));

export class InMemoryQuotationRepository implements QuotationRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  findById(org: OrganizationId, id: QuotationId): AsyncResult<Quotation | null> {
    const p = this.store.quotations.get(id);
    return Promise.resolve(ok(p?.organizationId === org ? Quotation.rehydrate(p) : null));
  }

  list(org: OrganizationId, scope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<Quotation>> {
    return Promise.resolve(ok(pageRows(this.store.quotations.values(), org, scope, page, (p) => Quotation.rehydrate(p))));
  }

  saveDraft(quotation: Quotation, expectedVersion: number | null, _meta: WriteMeta): AsyncResult<Quotation> {
    const p = quotation.snapshot();
    const existing = this.store.quotations.get(p.id);
    if (expectedVersion === null) {
      if (existing !== undefined) return Promise.resolve(conflict('quotation'));
      return Promise.resolve(ok(this.put({ ...p, version: 1 })));
    }
    if (existing?.organizationId !== p.organizationId) return Promise.resolve(err(SalesErrors.QuotationNotFound()));
    if (existing.status !== 'draft' || existing.version !== expectedVersion) return Promise.resolve(conflict('quotation'));
    return Promise.resolve(ok(this.put({ ...p, version: existing.version + 1 })));
  }

  transition(
    org: OrganizationId,
    id: QuotationId,
    t: QuotationTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Quotation> {
    const p = this.store.quotations.get(id);
    if (p?.organizationId !== org) return Promise.resolve(err(SalesErrors.QuotationNotFound({ quotationId: id })));
    if (p.version !== expectedVersion) return Promise.resolve(conflict('quotation'));
    const q = Quotation.rehydrate(p);
    const today = localDate(meta.now, this.store.settingsOf(org).timezone);
    let moved;
    switch (t.event) {
      case 'send': {
        const n = numberFor(this.store, org, 'quotation', meta.now);
        moved = q.send(n.number, n.fiscalYear, meta.now);
        break;
      }
      case 'accept':
        moved = q.accept(today, meta.now);
        break;
      case 'reject':
        moved = q.reject(t.reason, meta.now);
        break;
      case 'expire':
        moved = q.expire(today, meta.now) ? ok() : err(CommonErrors.InvalidStateTransition({ from: q.status, event: 'expire' }));
        break;
      case 'convert':
        moved = q.markConverted({ type: t.convertedType, id: t.convertedId }, meta.now);
        break;
    }
    if (!moved.ok) return Promise.resolve(moved);
    return Promise.resolve(ok(this.put({ ...q.snapshot(), version: p.version + 1 })));
  }

  listExpired(today: IsoDate, limit: number): AsyncResult<Quotation[]> {
    const rows = [...this.store.quotations.values()]
      .filter((p) => p.status === 'sent' && p.validUntil !== null && p.validUntil < today)
      .slice(0, limit);
    return Promise.resolve(ok(rows.map((p) => Quotation.rehydrate(p))));
  }

  private put(p: QuotationProps): Quotation {
    this.store.quotations.set(p.id, p);
    return Quotation.rehydrate(p);
  }
}

export class InMemorySalesOrderRepository implements SalesOrderRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  findById(org: OrganizationId, id: SalesOrderId): AsyncResult<SalesOrder | null> {
    const p = this.store.salesOrders.get(id);
    return Promise.resolve(ok(p?.organizationId === org ? SalesOrder.rehydrate(p) : null));
  }

  list(org: OrganizationId, scope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<SalesOrder>> {
    return Promise.resolve(ok(pageRows(this.store.salesOrders.values(), org, scope, page, (p) => SalesOrder.rehydrate(p))));
  }

  saveDraft(order: SalesOrder, expectedVersion: number | null, _meta: WriteMeta): AsyncResult<SalesOrder> {
    const p = order.snapshot();
    const existing = this.store.salesOrders.get(p.id);
    if (expectedVersion === null) {
      if (existing !== undefined) return Promise.resolve(conflict('sales order'));
      return Promise.resolve(ok(this.put({ ...p, version: 1 })));
    }
    if (existing?.organizationId !== p.organizationId) return Promise.resolve(err(SalesErrors.SalesOrderNotFound()));
    if (existing.status !== 'draft' || existing.version !== expectedVersion) return Promise.resolve(conflict('sales order'));
    return Promise.resolve(ok(this.put({ ...p, version: existing.version + 1 })));
  }

  transition(
    org: OrganizationId,
    id: SalesOrderId,
    t: SalesOrderTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<SalesOrder> {
    const p = this.store.salesOrders.get(id);
    if (p?.organizationId !== org) return Promise.resolve(err(SalesErrors.SalesOrderNotFound({ salesOrderId: id })));
    if (p.version !== expectedVersion) return Promise.resolve(conflict('sales order'));
    const so = SalesOrder.rehydrate(p);
    let moved;
    if (t.event === 'confirm') {
      const n = numberFor(this.store, org, 'sales_order', meta.now);
      moved = so.confirm(n.number, n.fiscalYear, meta.now);
    } else if (t.event === 'fulfil') {
      moved = so.fulfil(t.invoiceId, meta.now);
    } else {
      moved = so.cancel(t.reason, meta.now);
    }
    if (!moved.ok) return Promise.resolve(moved);
    return Promise.resolve(ok(this.put({ ...so.snapshot(), version: p.version + 1 })));
  }

  private put(p: SalesOrderProps): SalesOrder {
    this.store.salesOrders.set(p.id, p);
    return SalesOrder.rehydrate(p);
  }
}

export class InMemoryChallanRepository implements ChallanRepository {
  constructor(private readonly store: InMemorySalesStore) {}

  create(challan: DeliveryChallan, meta: WriteMeta): AsyncResult<DeliveryChallan> {
    const p = challan.snapshot();
    if (this.store.challans.has(p.id)) return Promise.resolve(conflict('challan'));
    const n = numberFor(this.store, p.organizationId, 'challan', meta.now);
    challan.assignNumber(n.number, n.fiscalYear, n.issueDate);
    return Promise.resolve(ok(this.put(challan.snapshot())));
  }

  findById(org: OrganizationId, id: ChallanId): AsyncResult<DeliveryChallan | null> {
    const p = this.store.challans.get(id);
    return Promise.resolve(ok(p?.organizationId === org ? DeliveryChallan.rehydrate(p) : null));
  }

  list(org: OrganizationId, scope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<DeliveryChallan>> {
    return Promise.resolve(ok(pageRows(this.store.challans.values(), org, scope, page, (p) => DeliveryChallan.rehydrate(p))));
  }

  transition(
    org: OrganizationId,
    id: ChallanId,
    t: { event: 'deliver' } | { event: 'cancel'; reason: string },
    meta: WriteMeta,
  ): AsyncResult<DeliveryChallan> {
    const p = this.store.challans.get(id);
    if (p?.organizationId !== org) return Promise.resolve(err(SalesErrors.ChallanNotFound({ challanId: id })));
    const c = DeliveryChallan.rehydrate(p);
    const moved = t.event === 'deliver' ? c.markDelivered(meta.now) : c.cancel(t.reason, meta.now);
    if (!moved.ok) return Promise.resolve(moved);
    return Promise.resolve(ok(this.put({ ...c.snapshot(), version: p.version + 1 })));
  }

  private put(p: ChallanProps): DeliveryChallan {
    this.store.challans.set(p.id, p);
    return DeliveryChallan.rehydrate(p);
  }
}
