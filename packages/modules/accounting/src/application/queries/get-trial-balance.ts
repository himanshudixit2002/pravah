import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildTrialBalance } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type ReportRangeInput,
  type TrialBalanceDto,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

export class GetTrialBalanceQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<TrialBalanceDto> {
    const parsed = parseInput(ReportRangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const rows = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery(parsed.value),
    );
    if (!rows.ok) return rows;
    const tb = buildTrialBalance(c.value.accounts, rows.value, c.value.currency);
    return ok({
      from: parsed.value.from,
      to: parsed.value.to,
      rows: tb.rows.map((r) => ({
        accountId: r.accountId,
        code: r.code,
        name: r.name,
        type: r.type,
        groupKey: r.groupKey,
        openingDebit: toMoneyDto(r.openingDebit),
        openingCredit: toMoneyDto(r.openingCredit),
        debit: toMoneyDto(r.debit),
        credit: toMoneyDto(r.credit),
        closingDebit: toMoneyDto(r.closingDebit),
        closingCredit: toMoneyDto(r.closingCredit),
      })),
      totals: {
        openingDebit: toMoneyDto(tb.totals.openingDebit),
        openingCredit: toMoneyDto(tb.totals.openingCredit),
        debit: toMoneyDto(tb.totals.debit),
        credit: toMoneyDto(tb.totals.credit),
        closingDebit: toMoneyDto(tb.totals.closingDebit),
        closingCredit: toMoneyDto(tb.totals.closingCredit),
      },
      isBalanced: tb.isBalanced,
    });
  }
}
