import { err, ok, type ActorContext, type AsyncResult, type BranchId } from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { type FiscalYearId } from '../../domain/ids';
import { buildBudgetVsActual } from '../../domain/reports';
import {
  BudgetVsActualInputSchema,
  type BudgetVsActualDto,
  type BudgetVsActualInput,
} from '../../contracts/budgets';
import { FEATURES } from '../access';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'settings' | 'reports' | 'periods' | 'budgets' | 'entitlements'
>;

/** Budget against the natural-sign actuals per account and month (`accounting.advanced`). */
export class GetBudgetVsActualQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: BudgetVsActualInput, ctx: ActorContext): AsyncResult<BudgetVsActualDto> {
    const parsed = parseInput(BudgetVsActualInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx, FEATURES.advanced);
    if (!c.ok) return c;
    const fy = await this.deps.periods.findFiscalYear(
      c.value.organizationId,
      parsed.value.fiscalYearId as FiscalYearId,
    );
    if (!fy.ok) return fy;
    if (fy.value === null)
      return err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: parsed.value.fiscalYearId }));
    const periods = await this.deps.periods.listPeriods(c.value.organizationId, fy.value.id);
    if (!periods.ok) return periods;
    const months = periods.value.map((p) => p.startDate.slice(0, 7));
    const budgets = await this.deps.budgets.list(c.value.organizationId, fy.value.id);
    if (!budgets.ok) return budgets;
    const scoped = budgets.value.filter(
      (b) => b.branchId === (parsed.value.branchId as BranchId | null),
    );
    const movements = await this.deps.reports.monthlyMovements(
      c.value.organizationId,
      balanceQuery({
        from: fy.value.startDate,
        to: fy.value.endDate,
        branchId: parsed.value.branchId,
      }),
    );
    if (!movements.ok) return movements;
    const rows = buildBudgetVsActual(
      scoped,
      movements.value,
      c.value.accounts,
      months,
      c.value.currency,
    );
    return ok({
      fiscalYearId: fy.value.id,
      months,
      rows: rows.map((r) => ({
        accountId: r.accountId,
        code: r.code,
        name: r.name,
        months: r.months.map((m) => ({
          month: m.month,
          budget: toMoneyDto(m.budget),
          actual: toMoneyDto(m.actual),
          variance: toMoneyDto(m.variance),
        })),
        budget: toMoneyDto(r.budget),
        actual: toMoneyDto(r.actual),
        variance: toMoneyDto(r.variance),
      })),
    });
  }
}
