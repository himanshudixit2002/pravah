import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CreateRecurringExpenseInputSchema,
  type CreateRecurringExpenseInput,
  type RecurringExpenseDto,
} from '../contracts/expenses';
import { isoDate } from '../domain/dates';
import { createRecurringExpense } from '../domain/recurring-expense';
import { PURCHASING_FEATURES, type MoneyAccountId } from '../domain/types';
import { PERMISSIONS, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toRecurringExpenseDto } from './dto';
import { DOCUMENT_CURRENCY } from './order-content';
import { priceSpend } from './spend';
import { parseInput } from './validate';

/**
 * Saves a recurring expense (rent on the 1st, a yearly subscription). Amount and GST are priced
 * once here; the recurring-expenses job records one expense per due occurrence.
 */
export class CreateRecurringExpenseUseCase {
  constructor(
    private readonly deps: Pick<
      PurchasingDeps,
      | 'vendors'
      | 'recurringExpenses'
      | 'expenseCategories'
      | 'business'
      | 'taxCalculator'
      | 'entitlements'
      | 'ids'
    >,
  ) {}

  async execute(
    input: CreateRecurringExpenseInput,
    ctx: ActorContext,
  ): AsyncResult<RecurringExpenseDto> {
    const orgId = requireManage(ctx, PERMISSIONS.expense);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateRecurringExpenseInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(
      this.deps.entitlements,
      orgId.value,
      PURCHASING_FEATURES.expenses,
    );
    if (!feature.ok) return feature;
    const p = parsed.value;
    const priced = await priceSpend(this.deps, ctx, orgId.value, p);
    if (!priced.ok) return priced;
    const recurring = createRecurringExpense({
      id: this.deps.ids.next<'RecurringExpenseId'>(),
      organizationId: orgId.value,
      name: p.name,
      categoryKey: p.categoryKey,
      description: p.description,
      currency: DOCUMENT_CURRENCY,
      ...priced.value,
      method: p.method,
      paidFromAccountId: (p.paidFromAccountId ?? null) as MoneyAccountId | null,
      frequency: p.frequency,
      startOn: isoDate(p.startOn),
      endOn: p.endOn === undefined || p.endOn === null ? null : isoDate(p.endOn),
      now: ctx.clock.now(),
    });
    if (!recurring.ok) return recurring;
    const saved = await this.deps.recurringExpenses.insert(recurring.value);
    return saved.ok ? ok(toRecurringExpenseDto(saved.value)) : saved;
  }
}
