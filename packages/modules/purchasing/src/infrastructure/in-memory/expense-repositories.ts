import {
  CommonErrors,
  Money,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { compareIsoDates, localDateOf, type IsoDate } from '../../domain/dates';
import { PurchasingErrors } from '../../domain/errors';
import { expenseRecordedEvent } from '../../domain/events';
import { type ExpenseProps } from '../../domain/expense';
import { defaultExpenseCategories, type ExpenseCategoryProps } from '../../domain/expense-category';
import {
  type ExpenseCategoryRepository,
  type ExpenseCategoryTotal,
  type ExpenseListQuery,
  type ExpenseRepository,
  type RecurringExpenseRepository,
  type RecurringRun,
  type WriteMeta,
} from '../../domain/ports';
import { type RecurringExpenseProps } from '../../domain/recurring-expense';
import { DOCUMENT_SERIES, type ExpenseId, type RecurringExpenseId } from '../../domain/types';
import { keysetPage, sameVersion, type InMemoryPurchasingDatabase } from './database';

const RECORD_SCOPE = 'purchasing.record_expense';

/** Mirrors `purchasing_record_expense`: number and `ExpenseRecorded` in one write. */
export class InMemoryExpenseRepository implements ExpenseRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  async record(expense: ExpenseProps, meta: WriteMeta): AsyncResult<ExpenseProps> {
    const replay = this.db.recall<ExpenseProps>(expense.organizationId, RECORD_SCOPE, meta);
    if (replay !== undefined) return ok(replay);
    const recorded = await recordExpense(this.db, expense, meta);
    return recorded.ok
      ? ok(this.db.remember(expense.organizationId, RECORD_SCOPE, meta, recorded.value))
      : recorded;
  }

  findById(organizationId: OrganizationId, id: ExpenseId): AsyncResult<ExpenseProps | null> {
    const expense = this.db.expenses.get(id);
    return Promise.resolve(ok(expense?.organizationId === organizationId ? expense : null));
  }

  list(query: ExpenseListQuery): AsyncResult<Page<ExpenseProps>> {
    const rows = [...this.db.expenses.values()].filter(
      (e) =>
        e.organizationId === query.organizationId &&
        (query.categoryKey === null || e.categoryKey === query.categoryKey) &&
        (query.vendorId === null || e.vendorId === query.vendorId) &&
        (query.from === null || e.at >= query.from) &&
        (query.to === null || e.at < query.to),
    );
    return Promise.resolve(
      ok(keysetPage(rows, (e) => [e.at.toISOString(), e.id], 'desc', query.limit, query.cursor)),
    );
  }

  totalsByCategory(
    organizationId: OrganizationId,
    from: Date,
    to: Date,
  ): AsyncResult<readonly ExpenseCategoryTotal[]> {
    const totals = new Map<string, ExpenseCategoryTotal>();
    for (const e of this.db.expenses.values()) {
      if (e.organizationId !== organizationId || e.at < from || e.at >= to) continue;
      const zero = Money.zero(e.currency);
      const sofar = totals.get(e.categoryKey) ?? {
        categoryKey: e.categoryKey,
        count: 0,
        amount: zero,
        taxAmount: zero,
        total: zero,
      };
      totals.set(e.categoryKey, {
        categoryKey: e.categoryKey,
        count: sofar.count + 1,
        amount: sofar.amount.add(e.totals.subtotal),
        taxAmount: sofar.taxAmount.add(e.totals.taxTotal),
        total: sofar.total.add(e.totals.total),
      });
    }
    return Promise.resolve(
      ok(
        [...totals.values()].sort(
          (a, b) => b.total.compare(a.total) || (a.categoryKey < b.categoryKey ? -1 : 1),
        ),
      ),
    );
  }
}

async function recordExpense(
  db: InMemoryPurchasingDatabase,
  expense: ExpenseProps,
  meta: WriteMeta,
): AsyncResult<ExpenseProps> {
  const category = [...db.categories.values()].find(
    (c) =>
      c.organizationId === expense.organizationId && c.key === expense.categoryKey && c.isActive,
  );
  if (category === undefined)
    return err(PurchasingErrors.CategoryNotFound({ categoryKey: expense.categoryKey }));
  const recorded = {
    ...expense,
    number: db.nextNumber(expense.organizationId, DOCUMENT_SERIES.expense, expense.at),
  };
  db.expenses.set(recorded.id, recorded);
  await db.publish(recorded.organizationId, [expenseRecordedEvent(recorded)], meta);
  return ok(recorded);
}

/** Mirrors `purchasing_ensure_categories` and the `expense_categories` key uniqueness. */
export class InMemoryExpenseCategoryRepository implements ExpenseCategoryRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  private of(organizationId: OrganizationId): ExpenseCategoryProps[] {
    return [...this.db.categories.values()]
      .filter((c) => c.organizationId === organizationId)
      .sort(
        (a, b) =>
          Number(b.isSystem) - Number(a.isSystem) ||
          (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
      );
  }

  ensureDefaults(organizationId: OrganizationId): AsyncResult<readonly ExpenseCategoryProps[]> {
    const existing = new Set(this.of(organizationId).map((c) => c.key));
    for (const category of defaultExpenseCategories(
      organizationId,
      this.db.ids,
      this.db.clock.now(),
    )) {
      if (!existing.has(category.key)) this.db.categories.set(category.id, category);
    }
    return Promise.resolve(ok(this.of(organizationId)));
  }

  insert(category: ExpenseCategoryProps): AsyncResult<ExpenseCategoryProps> {
    if (this.of(category.organizationId).some((c) => c.key === category.key))
      return Promise.resolve(err(PurchasingErrors.CategoryKeyTaken({ key: category.key })));
    this.db.categories.set(category.id, category);
    return Promise.resolve(ok(category));
  }

  findByKey(organizationId: OrganizationId, key: string): AsyncResult<ExpenseCategoryProps | null> {
    return Promise.resolve(ok(this.of(organizationId).find((c) => c.key === key) ?? null));
  }
}

/** Templates plus the worker's occurrence write (`purchasing_run_recurring_expenses`). */
export class InMemoryRecurringExpenseRepository implements RecurringExpenseRepository {
  constructor(private readonly db: InMemoryPurchasingDatabase) {}

  insert(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps> {
    this.db.recurring.set(recurring.id, recurring);
    return Promise.resolve(ok(recurring));
  }

  save(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps> {
    const stored = this.db.recurring.get(recurring.id);
    const fresh = sameVersion(
      stored?.organizationId === recurring.organizationId ? stored : undefined,
      recurring,
      'recurring expense',
    );
    if (!fresh.ok) return Promise.resolve(fresh);
    const saved = { ...recurring, version: recurring.version + 1 };
    this.db.recurring.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  findById(
    organizationId: OrganizationId,
    id: RecurringExpenseId,
  ): AsyncResult<RecurringExpenseProps | null> {
    const recurring = this.db.recurring.get(id);
    return Promise.resolve(ok(recurring?.organizationId === organizationId ? recurring : null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly RecurringExpenseProps[]> {
    return Promise.resolve(
      ok(
        [...this.db.recurring.values()]
          .filter((r) => r.organizationId === organizationId)
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1)),
      ),
    );
  }

  listDue(asOf: IsoDate | null, limit: number): AsyncResult<readonly RecurringExpenseProps[]> {
    const today = asOf ?? localDateOf(this.db.clock.now(), this.db.timeZone);
    return Promise.resolve(
      ok(
        [...this.db.recurring.values()]
          .filter(
            (r) => r.isActive && r.nextRunOn !== null && compareIsoDates(r.nextRunOn, today) <= 0,
          )
          .sort(
            (a, b) =>
              compareIsoDates(a.nextRunOn ?? today, b.nextRunOn ?? today) || (a.id < b.id ? -1 : 1),
          )
          .slice(0, limit),
      ),
    );
  }

  async recordOccurrence(
    recurring: RecurringExpenseProps,
    expense: ExpenseProps,
    meta: WriteMeta,
  ): AsyncResult<RecurringRun | null> {
    const stored = this.db.recurring.get(recurring.id);
    if (stored === undefined)
      return err(PurchasingErrors.RecurringExpenseNotFound({ id: recurring.id }));
    const duplicate = [...this.db.expenses.values()].some(
      (e) => e.recurringExpenseId === recurring.id && e.occurrenceOn === expense.occurrenceOn,
    );
    if (duplicate || stored.nextRunOn !== expense.occurrenceOn) return ok(null);
    if (stored.version !== recurring.version)
      return err(
        CommonErrors.Conflict({
          record: 'recurring expense',
          actual: stored.version,
          expected: recurring.version,
        }),
      );
    const recorded = await recordExpense(this.db, expense, meta);
    if (!recorded.ok) return recorded;
    const advanced = { ...recurring, version: stored.version + 1 };
    this.db.recurring.set(advanced.id, advanced);
    return ok({ recurring: advanced, expense: recorded.value });
  }
}
