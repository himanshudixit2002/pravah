import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildCashFlow } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type CashFlowDto,
  type ReportRangeInput,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

export class GetCashFlowQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<CashFlowDto> {
    const parsed = parseInput(ReportRangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const rows = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery(parsed.value),
    );
    if (!rows.ok) return rows;
    const cf = buildCashFlow(c.value.accounts, rows.value, c.value.currency);
    const section = (s: typeof cf.investing) => ({
      lines: s.lines.map((l) => ({
        accountId: l.accountId,
        code: l.code,
        name: l.name,
        amount: toMoneyDto(l.amount),
      })),
      total: toMoneyDto(s.total),
    });
    return ok({
      from: parsed.value.from,
      to: parsed.value.to,
      netProfit: toMoneyDto(cf.netProfit),
      depreciation: toMoneyDto(cf.depreciation),
      workingCapital: section(cf.workingCapital),
      operating: toMoneyDto(cf.operating),
      investing: section(cf.investing),
      financing: section(cf.financing),
      netChange: toMoneyDto(cf.netChange),
      openingCash: toMoneyDto(cf.openingCash),
      closingCash: toMoneyDto(cf.closingCash),
      reconciles: cf.reconciles,
    });
  }
}
