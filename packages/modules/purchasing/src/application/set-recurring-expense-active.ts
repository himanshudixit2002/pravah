import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SetRecurringExpenseActiveInputSchema,
  type RecurringExpenseDto,
  type SetRecurringExpenseActiveInput,
} from '../contracts/expenses';
import { PurchasingErrors } from '../domain/errors';
import { setRecurringActive } from '../domain/recurring-expense';
import { type RecurringExpenseId } from '../domain/types';
import { PERMISSIONS, checkVersion, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toRecurringExpenseDto } from './dto';
import { parseInput } from './validate';

/** Pauses or resumes a recurring expense; a paused template produces nothing until resumed. */
export class SetRecurringExpenseActiveUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'recurringExpenses'>) {}

  async execute(
    input: SetRecurringExpenseActiveInput,
    ctx: ActorContext,
  ): AsyncResult<RecurringExpenseDto> {
    const orgId = requireManage(ctx, PERMISSIONS.expense);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SetRecurringExpenseActiveInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.recurringExpenses.findById(
      orgId.value,
      parsed.value.recurringExpenseId as RecurringExpenseId,
    );
    if (!found.ok) return found;
    if (found.value === null)
      return err(
        PurchasingErrors.RecurringExpenseNotFound({ id: parsed.value.recurringExpenseId }),
      );
    const fresh = checkVersion(
      found.value.version,
      parsed.value.expectedVersion,
      'recurring expense',
    );
    if (!fresh.ok) return fresh;
    const next = setRecurringActive(found.value, parsed.value.isActive, ctx.clock.now());
    if (next === found.value) return ok(toRecurringExpenseDto(found.value));
    const saved = await this.deps.recurringExpenses.save(next);
    return saved.ok ? ok(toRecurringExpenseDto(saved.value)) : saved;
  }
}
