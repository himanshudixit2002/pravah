import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Page,
  type Result,
} from '@pravah/kernel';
import { addDaysToInstant } from '../../domain/dates';
import { PurchasingErrors } from '../../domain/errors';
import { vendorBillRecordedEvent, vendorBillVoidedEvent } from '../../domain/events';
import { unbilledQuantity, type GoodsReceiptProps } from '../../domain/goods-receipt';
import { summarizePayables, type PayablesSummary } from '../../domain/payables';
import { type BillListQuery, type VendorBillRepository, type WriteMeta } from '../../domain/ports';
import { DOCUMENT_SERIES, type VendorBillId, type VendorId } from '../../domain/types';
import { isOpen, isOverdue, type VendorBillProps } from '../../domain/vendor-bill';
import { keysetPage, sameVersion, type InMemoryPurchasingDatabase } from './database';

const RECORD_SCOPE = 'purchasing.record_bill';
const LIVE = new Set(['recorded', 'partially_paid', 'paid']);

/** Mirrors `purchasing_record_bill` / `purchasing_void_bill`: 3-way caps, numbering, events. */
export class InMemoryVendorBillRepository implements VendorBillRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  private ownBill(bill: VendorBillProps): VendorBillProps | undefined {
    const stored = this.db.bills.get(bill.id);
    return stored?.organizationId === bill.organizationId ? stored : undefined;
  }

  saveDraft(bill: VendorBillProps, _meta: WriteMeta): AsyncResult<VendorBillProps> {
    const stored = this.ownBill(bill);
    if (stored !== undefined) {
      if (stored.status !== 'draft')
        return Promise.resolve(err(PurchasingErrors.BillNotEditable({ status: stored.status })));
      const fresh = sameVersion(stored, bill, 'vendor bill');
      if (!fresh.ok) return Promise.resolve(fresh);
    }
    const saved = {
      ...bill,
      status: 'draft' as const,
      version: stored === undefined ? 1 : stored.version + 1,
    };
    this.db.bills.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  /**
   * The receipts after booking (`sign = 1`) or releasing (`sign = -1`) the bill's stock lines;
   * booking never takes a line above what is unbilled.
   */
  private billReceipts(
    bill: VendorBillProps,
    sign: 1 | -1,
  ): Result<Map<string, GoodsReceiptProps>, DomainError> {
    const changed = new Map<string, GoodsReceiptProps>();
    for (const line of bill.lines) {
      const receiptLineId = line.goodsReceiptLineId;
      const quantity = line.quantity;
      if (receiptLineId === null || quantity === null) continue;
      const receipt = [...this.db.receipts.values()].find(
        (r) =>
          r.organizationId === bill.organizationId && r.lines.some((l) => l.id === receiptLineId),
      );
      if (receipt === undefined)
        return err(PurchasingErrors.LineNotFound({ goodsReceiptLineId: receiptLineId }));
      if (receipt.vendorId !== bill.vendorId)
        return err(PurchasingErrors.VendorMismatch({ receiptId: receipt.id }));
      const current = changed.get(receipt.id) ?? receipt;
      const lines = current.lines.map((l) =>
        l.id !== receiptLineId
          ? l
          : {
              ...l,
              billedQuantity:
                sign === 1 ? l.billedQuantity.add(quantity) : l.billedQuantity.subtract(quantity),
            },
      );
      const target = lines.find((l) => l.id === receiptLineId);
      if (target !== undefined && sign === 1 && unbilledQuantity(target).isNegative())
        return err(PurchasingErrors.OverBilled({ goodsReceiptLineId: target.id }));
      changed.set(receipt.id, { ...current, lines });
    }
    return ok(changed);
  }

  async record(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps> {
    const replay = this.db.recall<VendorBillProps>(bill.organizationId, RECORD_SCOPE, meta);
    if (replay !== undefined) return ok(replay);
    const stored = this.ownBill(bill);
    if (stored !== undefined) {
      if (stored.status !== 'draft')
        return err(PurchasingErrors.BillNotEditable({ status: stored.status }));
      const fresh = sameVersion(stored, bill, 'vendor bill');
      if (!fresh.ok) return fresh;
    }
    if (bill.status !== 'recorded')
      return err(CommonErrors.InvalidStateTransition({ from: bill.status, event: 'record' }));
    const vendor = this.db.vendors.get(bill.vendorId);
    if (vendor?.organizationId !== bill.organizationId)
      return err(PurchasingErrors.VendorNotFound({ vendorId: bill.vendorId }));
    if (bill.vendorInvoiceNumber !== null) {
      const invoice = bill.vendorInvoiceNumber.toLowerCase();
      const duplicate = [...this.db.bills.values()].some(
        (b) =>
          b.id !== bill.id &&
          b.organizationId === bill.organizationId &&
          b.vendorId === bill.vendorId &&
          LIVE.has(b.status) &&
          b.vendorInvoiceNumber?.toLowerCase() === invoice,
      );
      if (duplicate)
        return err(
          PurchasingErrors.DuplicateVendorInvoice({
            vendorInvoiceNumber: bill.vendorInvoiceNumber,
          }),
        );
    }
    const receipts = this.billReceipts(bill, 1);
    if (!receipts.ok) return receipts;
    const recorded: VendorBillProps = {
      ...bill,
      number: this.db.nextNumber(bill.organizationId, DOCUMENT_SERIES.vendorBill, bill.billDate),
      version: stored === undefined ? 1 : stored.version + 1,
    };
    for (const receipt of receipts.value.values()) this.db.receipts.set(receipt.id, receipt);
    this.db.bills.set(recorded.id, recorded);
    await this.db.publish(recorded.organizationId, [vendorBillRecordedEvent(recorded)], meta);
    return ok(this.db.remember(bill.organizationId, RECORD_SCOPE, meta, recorded));
  }

  async void(bill: VendorBillProps, meta: WriteMeta): AsyncResult<VendorBillProps> {
    const stored = this.ownBill(bill);
    const fresh = sameVersion(stored, bill, 'vendor bill');
    if (!fresh.ok || stored === undefined)
      return fresh.ok ? err(PurchasingErrors.BillNotFound({ billId: bill.id })) : fresh;
    if (!stored.amountPaid.isZero() || !stored.amountDebited.isZero())
      return err(PurchasingErrors.BillNotVoidable({ billId: bill.id }));
    if (stored.status !== 'draft' && stored.status !== 'recorded')
      return err(CommonErrors.InvalidStateTransition({ from: stored.status, event: 'void' }));
    const wasRecorded = stored.status === 'recorded';
    const receipts = wasRecorded
      ? this.billReceipts(stored, -1)
      : ok(new Map<string, GoodsReceiptProps>());
    if (!receipts.ok) return receipts;
    const voided: VendorBillProps = { ...bill, status: 'void', version: stored.version + 1 };
    for (const receipt of receipts.value.values()) this.db.receipts.set(receipt.id, receipt);
    this.db.bills.set(voided.id, voided);
    if (wasRecorded)
      await this.db.publish(voided.organizationId, [vendorBillVoidedEvent(voided)], meta);
    return ok(voided);
  }

  findById(organizationId: OrganizationId, id: VendorBillId): AsyncResult<VendorBillProps | null> {
    const bill = this.db.bills.get(id);
    return Promise.resolve(ok(bill?.organizationId === organizationId ? bill : null));
  }

  findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorBillId[],
  ): AsyncResult<readonly VendorBillProps[]> {
    const wanted = new Set<string>(ids);
    return Promise.resolve(
      ok(
        [...this.db.bills.values()].filter(
          (b) => b.organizationId === organizationId && wanted.has(b.id),
        ),
      ),
    );
  }

  openBillsOfVendor(
    organizationId: OrganizationId,
    vendorId: VendorId,
  ): AsyncResult<readonly VendorBillProps[]> {
    return Promise.resolve(
      ok(
        [...this.db.bills.values()].filter(
          (b) => b.organizationId === organizationId && b.vendorId === vendorId && isOpen(b),
        ),
      ),
    );
  }

  list(query: BillListQuery): AsyncResult<Page<VendorBillProps>> {
    const horizon = addDaysToInstant(query.asOf, query.dueSoonDays);
    const rows = [...this.db.bills.values()].filter(
      (b) =>
        b.organizationId === query.organizationId &&
        (query.statuses === null || query.statuses.includes(b.status)) &&
        (query.vendorId === null || b.vendorId === query.vendorId) &&
        (query.due === null ||
          (query.due === 'overdue'
            ? isOverdue(b, query.asOf)
            : isOpen(b) && b.dueAt !== null && b.dueAt >= query.asOf && b.dueAt < horizon)),
    );
    return Promise.resolve(
      ok(
        keysetPage(
          rows,
          (b) => [b.billDate.toISOString(), b.id],
          'desc',
          query.limit,
          query.cursor,
        ),
      ),
    );
  }

  payablesSummary(
    organizationId: OrganizationId,
    asOf: Date,
    dueSoonDays: number,
    topVendors: number,
  ): AsyncResult<PayablesSummary> {
    const bills = [...this.db.bills.values()].filter((b) => b.organizationId === organizationId);
    const vendorNames = new Map(
      [...this.db.vendors.values()]
        .filter((v) => v.organizationId === organizationId)
        .map((v) => [v.id as string, v.name]),
    );
    return Promise.resolve(
      ok(summarizePayables({ bills, vendorNames, asOf, currency: 'INR', dueSoonDays, topVendors })),
    );
  }
}
