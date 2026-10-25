import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildBalanceSheet } from '../../domain/reports';
import { AsOfInputSchema, type AsOfInput, type BalanceSheetDto } from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto, toSectionDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

export class GetBalanceSheetQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: AsOfInput, ctx: ActorContext): AsyncResult<BalanceSheetDto> {
    const parsed = parseInput(AsOfInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const rows = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery({
        from: null,
        to: parsed.value.asOf,
        branchId: parsed.value.branchId,
        includeClosing: true,
      }),
    );
    if (!rows.ok) return rows;
    const bs = buildBalanceSheet(c.value.accounts, rows.value, c.value.currency);
    return ok({
      asOf: parsed.value.asOf,
      assets: bs.assets.map(toSectionDto),
      liabilities: bs.liabilities.map(toSectionDto),
      equity: bs.equity.map(toSectionDto),
      currentEarnings: toMoneyDto(bs.currentEarnings),
      totalAssets: toMoneyDto(bs.totalAssets),
      totalLiabilities: toMoneyDto(bs.totalLiabilities),
      totalEquity: toMoneyDto(bs.totalEquity),
      isBalanced: bs.isBalanced,
    });
  }
}
