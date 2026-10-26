import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordExpenseInputSchema,
  type ExpenseDto,
  type RecordExpenseInput,
} from '../contracts/expenses';
import { buildExpense } from '../domain/expense';
import { PURCHASING_FEATURES, type FileId, type MoneyAccountId } from '../domain/types';
import { PERMISSIONS, requireManage, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toExpenseDto } from './dto';
import { DOCUMENT_CURRENCY } from './order-content';
import { priceSpend } from './spend';
import { parseInput, textOrNull } from './validate';

/**
 * Records an expense paid on the spot (`EXP/<fiscal year>/<n>`) with its category, optional GST
 * input, the account it was paid from and the receipt photo. Appends `ExpenseRecorded`, which
 * accounting posts to the category's expense account.
 */
export class RecordExpenseUseCase {
  constructor(
    private readonly deps: Pick<
      PurchasingDeps,
      | 'vendors'
      | 'expenses'
      | 'expenseCategories'
      | 'business'
      | 'taxCalculator'
      | 'entitlements'
      | 'ids'
    >,
  ) {}

  async execute(input: RecordExpenseInput, ctx: ActorContext): AsyncResult<ExpenseDto> {
    const orgId = requireManage(ctx, PERMISSIONS.expense);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordExpenseInputSchema, input);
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
    const now = ctx.clock.now();
    const expense = buildExpense({
      id: this.deps.ids.next<'ExpenseId'>(),
      organizationId: orgId.value,
      categoryKey: p.categoryKey,
      description: p.description,
      payeeName: textOrNull(p.payeeName),
      at: p.at === undefined ? now : new Date(p.at),
      currency: DOCUMENT_CURRENCY,
      ...priced.value,
      method: p.method,
      paidFromAccountId: (p.paidFromAccountId ?? null) as MoneyAccountId | null,
      reference: textOrNull(p.reference),
      receiptFileId: (p.receiptFileId ?? null) as FileId | null,
      recurringExpenseId: null,
      occurrenceOn: null,
      now,
    });
    if (!expense.ok) return expense;
    const recorded = await this.deps.expenses.record(
      expense.value,
      writeMeta(ctx, p.idempotencyKey),
    );
    return recorded.ok ? ok(toExpenseDto(recorded.value)) : recorded;
  }
}
