import { err, ok, type AsyncResult } from '@pravah/kernel';
import { applyBillChange, type BillChange, type ExpenseDelta } from '../../domain/costs';
import { ReportingErrors } from '../../domain/errors';
import { type ApplyOutcome, type CostProjectionStore } from '../../domain/ports';
import {
  deltaApplies,
  snapshotSupersedes,
  stateFromSnapshot,
  stockItemKey,
  type StockChange,
  type StockDelta,
  type StockItemKey,
} from '../../domain/stock';
import { key, type InMemoryReportingDatabase } from './database';

const AGGREGATE = { expense: 'expense', bill: 'bill', stock: 'stock' } as const;

/** Mirrors `reporting_apply_expense`, `reporting_apply_bill` and `reporting_apply_stock`. */
export class InMemoryCostProjectionStore implements CostProjectionStore {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  applyExpense(eventId: string, delta: ExpenseDelta): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.expense)) return Promise.resolve(ok('duplicate'));
    const problem = this.db.checkExpenseCurrency(delta);
    if (problem !== null) return Promise.resolve(err(problem));
    this.db.markApplied(eventId, AGGREGATE.expense);
    this.db.addExpense(delta);
    return Promise.resolve(ok('applied'));
  }

  applyBill(eventId: string, change: BillChange): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.bill)) return Promise.resolve(ok('duplicate'));
    const existing = this.db.billFacts.get(change.billId);
    if (existing !== undefined && existing.organizationId !== change.organizationId) {
      return Promise.resolve(
        err(
          ReportingErrors.EventInvalid({
            reason: 'bill of another organization',
            billId: change.billId,
          }),
        ),
      );
    }
    this.db.markApplied(eventId, AGGREGATE.bill);
    this.db.billFacts.set(change.billId, applyBillChange(existing ?? null, change));
    return Promise.resolve(ok('applied'));
  }

  applyStock(eventId: string, change: StockChange): AsyncResult<ApplyOutcome> {
    if (this.db.wasApplied(eventId, AGGREGATE.stock)) return Promise.resolve(ok('duplicate'));
    this.db.markApplied(eventId, AGGREGATE.stock);
    if (change.kind === 'snapshot') {
      const k = stockItemKey(change.snapshot.item);
      const current = this.db.lowStock.get(k) ?? null;
      if (snapshotSupersedes(current, change.snapshot)) {
        this.db.lowStock.set(
          k,
          stateFromSnapshot(change.snapshot, this.deltasOf(change.snapshot.item)),
        );
      }
      return Promise.resolve(ok('applied'));
    }
    change.deltas.forEach((delta, index) => {
      this.db.stockDeltas.set(key(eventId, String(index)), delta);
      const k = stockItemKey(delta.item);
      const current = this.db.lowStock.get(k);
      if (current !== undefined && deltaApplies(current, delta)) {
        this.db.lowStock.set(k, {
          ...current,
          adjustmentScaled: current.adjustmentScaled + delta.deltaScaled,
        });
      }
    });
    return Promise.resolve(ok('applied'));
  }

  private deltasOf(item: StockItemKey): StockDelta[] {
    const wanted = stockItemKey(item);
    return [...this.db.stockDeltas.values()].filter((delta) => stockItemKey(delta.item) === wanted);
  }
}
