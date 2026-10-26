import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RunRecurringExpensesInputSchema,
  type RecurringRunDto,
  type RunRecurringExpensesInput,
} from '../contracts/expenses';
import { isoDate, localDateOf, startOfLocalDay, type IsoDate } from '../domain/dates';
import { buildExpense } from '../domain/expense';
import {
  advanceSchedule,
  dueOccurrences,
  type RecurringExpenseProps,
} from '../domain/recurring-expense';
import { requireService, writeMeta } from './access';
import { type PurchasingDeps } from './deps';
import { toExpenseDto } from './dto';
import { parseInput } from './validate';

export interface RunRecurringExpensesOutput {
  readonly runs: readonly RecurringRunDto[];
  /** Templates that stopped on an error; the next run retries them from where they stopped. */
  readonly failed: number;
}

const DEFAULT_BATCH = 100;

/**
 * Scheduled job (service role, daily): records every due occurrence of every active recurring
 * expense, oldest first, each in its own unit of work that also advances the schedule. A repeated
 * or concurrent run of an occurrence is a no-op, and a failing template does not stop the others.
 */
export class RunRecurringExpensesUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'recurringExpenses' | 'ids'>) {}

  async execute(
    input: RunRecurringExpensesInput,
    ctx: ActorContext,
  ): AsyncResult<RunRecurringExpensesOutput> {
    const service = requireService(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(RunRecurringExpensesInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf === undefined ? null : isoDate(parsed.value.asOf);
    const due = await this.deps.recurringExpenses.listDue(
      asOf,
      parsed.value.limit ?? DEFAULT_BATCH,
    );
    if (!due.ok) return due;
    const runs: RecurringRunDto[] = [];
    let failed = 0;
    for (const template of due.value) {
      const outcome = await this.runTemplate(template, asOf ?? localDateOf(ctx.clock.now()), ctx);
      runs.push(...outcome.runs);
      if (outcome.failed) failed += 1;
    }
    return ok({ runs, failed });
  }

  private async runTemplate(
    template: RecurringExpenseProps,
    asOf: IsoDate,
    ctx: ActorContext,
  ): Promise<{ runs: RecurringRunDto[]; failed: boolean }> {
    const runs: RecurringRunDto[] = [];
    let current = template;
    for (const date of dueOccurrences(template, asOf)) {
      const now = ctx.clock.now();
      const expense = buildExpense({
        id: this.deps.ids.next<'ExpenseId'>(),
        organizationId: current.organizationId,
        categoryKey: current.categoryKey,
        description: current.description,
        vendorId: current.vendorId,
        payeeName: null,
        branchId: current.branchId,
        at: startOfLocalDay(date),
        currency: current.currency,
        taxRateBasisPoints: current.taxRateBasisPoints,
        totals: current.totals,
        taxBreakup: current.taxBreakup,
        method: current.method,
        paidFromAccountId: current.paidFromAccountId,
        reference: null,
        receiptFileId: null,
        recurringExpenseId: current.id,
        occurrenceOn: date,
        now,
      });
      const advanced = expense.ok ? advanceSchedule(current, date, now) : expense;
      if (!expense.ok || !advanced.ok) {
        ctx.logger.warn('recurring expense skipped', {
          recurringExpenseId: current.id,
          occurrenceOn: date,
          code: advanced.ok ? null : advanced.error.code,
        });
        return { runs, failed: true };
      }
      const run = await this.deps.recurringExpenses.recordOccurrence(
        advanced.value,
        expense.value,
        writeMeta(ctx),
      );
      if (!run.ok) {
        ctx.logger.warn('recurring expense failed', {
          recurringExpenseId: current.id,
          occurrenceOn: date,
          code: run.error.code,
        });
        return { runs, failed: true };
      }
      // Another worker recorded this occurrence first: it owns the rest of this template's run.
      if (run.value === null) return { runs, failed: false };
      current = run.value.recurring;
      runs.push({
        recurringExpenseId: current.id,
        occurrenceOn: date,
        expense: toExpenseDto(run.value.expense),
      });
    }
    return { runs, failed: false };
  }
}
