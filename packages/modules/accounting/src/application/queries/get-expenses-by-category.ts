import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildExpensesByCategory } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type ExpensesByCategoryDto,
  type ReportRangeInput,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toMoneyDto, toSectionDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

export class GetExpensesByCategoryQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<ExpensesByCategoryDto> {
    const parsed = parseInput(ReportRangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const rows = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery(parsed.value),
    );
    if (!rows.ok) return rows;
    const report = buildExpensesByCategory(c.value.accounts, rows.value, c.value.currency);
    return ok({
      from: parsed.value.from,
      to: parsed.value.to,
      sections: report.sections.map(toSectionDto),
      total: toMoneyDto(report.total),
    });
  }
}
