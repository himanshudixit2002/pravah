import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildProfitAndLoss, comparePeriods } from '../../domain/reports';
import {
  ComparePeriodsInputSchema,
  type ComparePeriodsInput,
  type PeriodComparisonDto,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

/** P&L of two ranges side by side with absolute and percentage change. */
export class ComparePeriodsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ComparePeriodsInput, ctx: ActorContext): AsyncResult<PeriodComparisonDto> {
    const parsed = parseInput(ComparePeriodsInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const current = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery({ ...parsed.value.current, branchId: parsed.value.branchId }),
    );
    if (!current.ok) return current;
    const previous = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery({ ...parsed.value.previous, branchId: parsed.value.branchId }),
    );
    if (!previous.ok) return previous;
    const cmp = comparePeriods(
      buildProfitAndLoss(c.value.accounts, current.value, c.value.currency),
      buildProfitAndLoss(c.value.accounts, previous.value, c.value.currency),
      c.value.currency,
    );
    const line = (l: (typeof cmp.income)[number]) => ({
      accountId: l.accountId,
      code: l.code,
      name: l.name,
      current: toMoneyDto(l.current),
      previous: toMoneyDto(l.previous),
      change: toMoneyDto(l.change),
      changeBasisPoints: l.changeBasisPoints === null ? null : l.changeBasisPoints.toString(),
    });
    return ok({
      income: cmp.income.map(line),
      expenses: cmp.expenses.map(line),
      netProfit: {
        current: toMoneyDto(cmp.netProfit.current),
        previous: toMoneyDto(cmp.netProfit.previous),
        change: toMoneyDto(cmp.netProfit.change),
      },
    });
  }
}
