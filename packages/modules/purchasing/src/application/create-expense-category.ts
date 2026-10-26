import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CreateExpenseCategoryInputSchema,
  type CreateExpenseCategoryInput,
  type ExpenseCategoryDto,
} from '../contracts/expenses';
import { createExpenseCategory } from '../domain/expense-category';
import { PurchasingErrors } from '../domain/errors';
import { PERMISSIONS, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toExpenseCategoryDto } from './dto';
import { parseInput } from './validate';

/**
 * Adds a custom expense category next to the seeded ones. Its key is the accounting mapping
 * (`expense_<key>`), so it is fixed at creation; the seeded keys are taken first.
 */
export class CreateExpenseCategoryUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'expenseCategories' | 'ids'>) {}

  async execute(
    input: CreateExpenseCategoryInput,
    ctx: ActorContext,
  ): AsyncResult<ExpenseCategoryDto> {
    const orgId = requireManage(ctx, PERMISSIONS.expense);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateExpenseCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const existing = await this.deps.expenseCategories.ensureDefaults(orgId.value);
    if (!existing.ok) return existing;
    const category = createExpenseCategory({
      id: this.deps.ids.next<'ExpenseCategoryId'>(),
      organizationId: orgId.value,
      name: parsed.value.name,
      key: parsed.value.key,
      now: ctx.clock.now(),
    });
    if (!category.ok) return category;
    if (existing.value.some((c) => c.key === category.value.key))
      return err(PurchasingErrors.CategoryKeyTaken({ key: category.value.key }));
    const saved = await this.deps.expenseCategories.insert(category.value);
    return saved.ok ? ok(toExpenseCategoryDto(saved.value)) : saved;
  }
}
