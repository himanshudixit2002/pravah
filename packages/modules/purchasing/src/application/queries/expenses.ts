import {
  CommonErrors,
  err,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  GetExpenseSummaryInputSchema,
  ListExpensesInputSchema,
  type ExpenseCategoryDto,
  type ExpensePageDto,
  type ExpenseSummaryDto,
  type GetExpenseSummaryInput,
  type ListExpensesInput,
  type RecurringExpenseDto,
} from '../../contracts/expenses';
import { type VendorId } from '../../domain/types';
import { PERMISSIONS, VIEW_PERMISSIONS, requireAny } from '../access';
import { type PurchasingDeps } from '../deps';
import { toExpenseCategoryDto, toExpenseDto, toRecurringExpenseDto } from '../dto';
import { parseInput } from '../validate';

/** Expenses, newest first, by category, vendor and period. */
export class ListExpensesQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'expenses'>) {}

  async execute(input: ListExpensesInput, ctx: ActorContext): AsyncResult<ExpensePageDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.expenses);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListExpensesInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.expenses.list({
      organizationId: orgId.value,
      categoryKey: parsed.value.categoryKey ?? null,
      vendorId: (parsed.value.vendorId ?? null) as VendorId | null,
      from: parsed.value.from == null ? null : new Date(parsed.value.from),
      to: parsed.value.to == null ? null : new Date(parsed.value.to),
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({ items: listed.value.items.map(toExpenseDto), nextCursor: listed.value.nextCursor });
  }
}

/** Expense totals per category for a period (largest first). */
export class GetExpenseSummaryQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'expenses'>) {}

  async execute(input: GetExpenseSummaryInput, ctx: ActorContext): AsyncResult<ExpenseSummaryDto> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.expenses);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetExpenseSummaryInputSchema, input);
    if (!parsed.ok) return parsed;
    const from = new Date(parsed.value.from);
    const to = new Date(parsed.value.to);
    if (to <= from)
      return err(CommonErrors.ValidationFailed({ field: 'to', reason: 'after from' }));
    const totals = await this.deps.expenses.totalsByCategory(orgId.value, from, to);
    if (!totals.ok) return totals;
    return ok({
      from: from.toISOString(),
      to: to.toISOString(),
      categories: totals.value.map((t) => ({
        categoryKey: t.categoryKey,
        count: t.count,
        amount: t.amount.toJSON(),
        taxAmount: t.taxAmount.toJSON(),
        total: t.total.toJSON(),
      })),
    });
  }
}

/** Every expense category, seeding the defaults the first time an organization asks. */
export class ListExpenseCategoriesQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'expenseCategories'>) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<ExpenseCategoryDto[]> {
    const orgId = requireAny(ctx, [...VIEW_PERMISSIONS.expenses, PERMISSIONS.purchase]);
    if (!orgId.ok) return orgId;
    const categories = await this.deps.expenseCategories.ensureDefaults(orgId.value);
    return categories.ok ? ok(categories.value.map(toExpenseCategoryDto)) : categories;
  }
}

export class ListRecurringExpensesQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'recurringExpenses'>) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<RecurringExpenseDto[]> {
    const orgId = requireAny(ctx, VIEW_PERMISSIONS.expenses);
    if (!orgId.ok) return orgId;
    const listed = await this.deps.recurringExpenses.list(orgId.value);
    return listed.ok ? ok(listed.value.map(toRecurringExpenseDto)) : listed;
  }
}
