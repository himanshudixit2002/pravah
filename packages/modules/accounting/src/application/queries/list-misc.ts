import {
  ensureFeature,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type FiscalYearId } from '../../domain/ids';
import {
  ListBudgetsInputSchema,
  type BudgetDto,
  type ListBudgetsInput,
} from '../../contracts/budgets';
import { EmptyInputSchema, type EmptyInput } from '../../contracts/common';
import { type RecurringJournalDto } from '../../contracts/journals';
import { FEATURES, requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toBudgetDto, toRecurringJournalDto } from '../dto';
import { parseInput } from '../validate';

/** Recurring journal templates of the organisation with their next run (`ledger.view`). */
export class ListRecurringJournalsQuery {
  constructor(private readonly deps: Pick<AccountingDeps, 'recurring'>) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<readonly RecurringJournalDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const list = await this.deps.recurring.list(orgId.value);
    if (!list.ok) return list;
    return ok(list.value.map(toRecurringJournalDto));
  }
}

/** Budgets of one fiscal year (`ledger.view`, `accounting.advanced`). */
export class ListBudgetsQuery {
  constructor(private readonly deps: Pick<AccountingDeps, 'budgets' | 'entitlements'>) {}

  async execute(input: ListBudgetsInput, ctx: ActorContext): AsyncResult<readonly BudgetDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const entitled = await ensureFeature(this.deps.entitlements, orgId.value, FEATURES.advanced);
    if (!entitled.ok) return entitled;
    const parsed = parseInput(ListBudgetsInputSchema, input);
    if (!parsed.ok) return parsed;
    const list = await this.deps.budgets.list(
      orgId.value,
      parsed.value.fiscalYearId as FiscalYearId,
    );
    if (!list.ok) return list;
    return ok(list.value.map(toBudgetDto));
  }
}
