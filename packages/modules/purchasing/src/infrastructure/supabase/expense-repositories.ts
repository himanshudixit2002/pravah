import {
  CommonErrors,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { type IsoDate } from '../../domain/dates';
import { type ExpenseProps } from '../../domain/expense';
import { type ExpenseCategoryProps } from '../../domain/expense-category';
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
import { type ExpenseId, type RecurringExpenseId } from '../../domain/types';
import { call, many, one, type PurchasingClientLike } from './client';
import { newestFirst } from './document-repositories';
import {
  ExpenseRowSchema,
  ExpenseTotalsJson,
  expensePayload,
  toExpense,
  toExpenseTotals,
} from './rows-expenses';
import {
  CategoryRowSchema,
  RecurringRowSchema,
  recurringColumns,
  toCategory,
  toRecurring,
} from './rows-masters';

export const EXPENSE_FUNCTIONS = {
  record: 'purchasing_record_expense',
  totals: 'purchasing_expense_totals',
  ensureCategories: 'purchasing_ensure_categories',
  dueRecurring: 'purchasing_due_recurring_expenses',
  runRecurring: 'purchasing_run_recurring_expense',
} as const;

/** Expenses through `purchasing_record_expense`, reads under RLS. */
export class SupabaseExpenseRepository implements ExpenseRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async record(expense: ExpenseProps, meta: WriteMeta): AsyncResult<ExpenseProps> {
    const row = await call(
      this.client,
      EXPENSE_FUNCTIONS.record,
      {
        p_org: expense.organizationId,
        p_expense: expensePayload(expense),
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      ExpenseRowSchema,
    );
    return row.ok ? ok(toExpense(row.value)) : row;
  }

  async findById(organizationId: OrganizationId, id: ExpenseId): AsyncResult<ExpenseProps | null> {
    const row = await one(
      this.client
        .from('expenses')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      ExpenseRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toExpense(row.value)) : row;
  }

  async list(query: ExpenseListQuery): AsyncResult<Page<ExpenseProps>> {
    let builder = this.client
      .from('expenses')
      .select('*')
      .eq('organization_id', query.organizationId);
    if (query.categoryKey !== null) builder = builder.eq('category_key', query.categoryKey);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    if (query.from !== null) builder = builder.gte('at', query.from.toISOString());
    if (query.to !== null) builder = builder.lt('at', query.to.toISOString());
    const rows = await many(
      newestFirst(builder, 'at', query.cursor, query.limit),
      ExpenseRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.at, r.id]));
    return ok({ items: page.items.map(toExpense), nextCursor: page.nextCursor });
  }

  async totalsByCategory(
    organizationId: OrganizationId,
    from: Date,
    to: Date,
  ): AsyncResult<readonly ExpenseCategoryTotal[]> {
    const totals = await call(
      this.client,
      EXPENSE_FUNCTIONS.totals,
      { p_org: organizationId, p_from: from.toISOString(), p_to: to.toISOString() },
      ExpenseTotalsJson,
    );
    return totals.ok ? ok(toExpenseTotals(totals.value)) : totals;
  }
}

/** Categories: defaults seeded by `purchasing_ensure_categories`, custom ones inserted under RLS. */
export class SupabaseExpenseCategoryRepository implements ExpenseCategoryRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async ensureDefaults(
    organizationId: OrganizationId,
  ): AsyncResult<readonly ExpenseCategoryProps[]> {
    const rows = await call(
      this.client,
      EXPENSE_FUNCTIONS.ensureCategories,
      { p_org: organizationId },
      z.array(CategoryRowSchema),
    );
    return rows.ok ? ok(rows.value.map(toCategory)) : rows;
  }

  async insert(category: ExpenseCategoryProps): AsyncResult<ExpenseCategoryProps> {
    const row = await one(
      this.client
        .from('expense_categories')
        .insert({
          id: category.id,
          organization_id: category.organizationId,
          key: category.key,
          name: category.name,
          is_active: category.isActive,
        })
        .select('*')
        .maybeSingle(),
      CategoryRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'the category insert returned no row' }))
      : ok(toCategory(row.value));
  }

  async findByKey(
    organizationId: OrganizationId,
    key: string,
  ): AsyncResult<ExpenseCategoryProps | null> {
    const row = await one(
      this.client
        .from('expense_categories')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('key', key)
        .maybeSingle(),
      CategoryRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toCategory(row.value)) : row;
  }
}

const RecurringRunJson = z.union([
  z.null(),
  z.object({ recurring: RecurringRowSchema, expense: ExpenseRowSchema }),
]);

/** Templates under RLS (expense.manage); the job runs `purchasing_run_recurring_expense` (service role). */
export class SupabaseRecurringExpenseRepository implements RecurringExpenseRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async insert(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps> {
    const row = await one(
      this.client
        .from('recurring_expenses')
        .insert(recurringColumns(recurring))
        .select('*')
        .maybeSingle(),
      RecurringRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'the recurring expense insert returned no row' }))
      : ok(toRecurring(row.value));
  }

  async save(recurring: RecurringExpenseProps): AsyncResult<RecurringExpenseProps> {
    const row = await one(
      this.client
        .from('recurring_expenses')
        .update({
          name: recurring.name,
          description: recurring.description,
          vendor_id: recurring.vendorId,
          branch_id: recurring.branchId,
          method: recurring.method,
          paid_from_account_id: recurring.paidFromAccountId,
          end_on: recurring.endOn,
          is_active: recurring.isActive,
        })
        .eq('id', recurring.id)
        .eq('organization_id', recurring.organizationId)
        .eq('version', recurring.version)
        .select('*')
        .maybeSingle(),
      RecurringRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Conflict({ record: 'recurring expense', expected: recurring.version }))
      : ok(toRecurring(row.value));
  }

  async findById(
    organizationId: OrganizationId,
    id: RecurringExpenseId,
  ): AsyncResult<RecurringExpenseProps | null> {
    const row = await one(
      this.client
        .from('recurring_expenses')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      RecurringRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toRecurring(row.value)) : row;
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly RecurringExpenseProps[]> {
    const rows = await many(
      this.client
        .from('recurring_expenses')
        .select('*')
        .eq('organization_id', organizationId)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .limit(500),
      RecurringRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toRecurring)) : rows;
  }

  async listDue(
    asOf: IsoDate | null,
    limit: number,
  ): AsyncResult<readonly RecurringExpenseProps[]> {
    const rows = await call(
      this.client,
      EXPENSE_FUNCTIONS.dueRecurring,
      { p_as_of: asOf, p_limit: limit },
      z.array(RecurringRowSchema),
    );
    return rows.ok ? ok(rows.value.map(toRecurring)) : rows;
  }

  async recordOccurrence(
    recurring: RecurringExpenseProps,
    expense: ExpenseProps,
    meta: WriteMeta,
  ): AsyncResult<RecurringRun | null> {
    const result = await call(
      this.client,
      EXPENSE_FUNCTIONS.runRecurring,
      {
        p_recurring_id: recurring.id,
        p_occurrence_on: expense.occurrenceOn,
        p_expense_id: expense.id,
        p_correlation_id: meta.correlationId,
      },
      RecurringRunJson,
    );
    if (!result.ok) return result;
    return ok(
      result.value === null
        ? null
        : {
            recurring: toRecurring(result.value.recurring),
            expense: toExpense(result.value.expense),
          },
    );
  }
}
