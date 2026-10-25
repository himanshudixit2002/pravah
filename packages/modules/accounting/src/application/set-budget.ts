import {
  Money,
  err,
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { monthsOfRange, validateBudgetAmounts, type Budget } from '../domain/budget';
import { AccountingErrors } from '../domain/errors';
import { type AccountId, type FiscalYearId } from '../domain/ids';
import { SetBudgetInputSchema, type BudgetDto, type SetBudgetInput } from '../contracts/budgets';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toBudgetDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'periods' | 'budgets' | 'settings' | 'ids' | 'entitlements'
>;

/**
 * Sets (or replaces) the monthly budget of one account for a fiscal year, optionally per branch
 * (`ledger.post`, `accounting.advanced`). Months outside the fiscal year are refused.
 */
export class SetBudgetUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: SetBudgetInput, ctx: ActorContext): AsyncResult<BudgetDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.advanced);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SetBudgetInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const branchId = p.branchId as BranchId | null;
    const branch = requireBranchAccess(ctx, branchId);
    if (!branch.ok) return branch;
    const fy = await this.deps.periods.findFiscalYear(orgId.value, p.fiscalYearId as FiscalYearId);
    if (!fy.ok) return fy;
    if (fy.value === null)
      return err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: p.fiscalYearId }));
    const account = await this.deps.accounts.findById(orgId.value, p.accountId as AccountId);
    if (!account.ok) return account;
    if (!account.value?.isActive)
      return err(AccountingErrors.AccountNotFound({ accountId: p.accountId }));
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const amounts = validateBudgetAmounts(
      p.periodAmounts.map((m) => ({ month: m.month, amount: Money.fromJSON(m.amount) })),
      settings.value.currency,
    );
    if (!amounts.ok) return amounts;
    const yearMonths = new Set(monthsOfRange(fy.value.startDate, fy.value.endDate));
    for (const month of amounts.value.keys()) {
      if (!yearMonths.has(month))
        return err(
          AccountingErrors.BudgetInvalid({ field: 'month', month, fiscalYear: fy.value.label }),
        );
    }
    const existing = await this.deps.budgets.find(
      orgId.value,
      fy.value.id,
      account.value.id,
      branchId,
    );
    if (!existing.ok) return existing;
    const now = ctx.clock.now();
    const budget: Budget = {
      id: existing.value?.id ?? this.deps.ids.next<'BudgetId'>(),
      organizationId: orgId.value,
      fiscalYearId: fy.value.id,
      accountId: account.value.id,
      branchId,
      currency: settings.value.currency,
      periodAmounts: amounts.value,
      version: existing.value?.version ?? 1,
      createdAt: existing.value?.createdAt ?? now,
      updatedAt: now,
    };
    const saved = await this.deps.budgets.upsert(budget);
    if (!saved.ok) return saved;
    return ok(toBudgetDto(saved.value));
  }
}
