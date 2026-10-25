import { ok, type ActorContext, type AsyncResult, type BranchId } from '@pravah/kernel';
import { buildDayBook } from '../../domain/reports';
import {
  ReportRangeInputSchema,
  type DayBookDto,
  type ReportRangeInput,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toLedgerEntryDto, toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { range, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

export class GetDayBookQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReportRangeInput, ctx: ActorContext): AsyncResult<DayBookDto> {
    const parsed = parseInput(ReportRangeInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const r = range(parsed.value);
    const entries = await this.deps.reports.ledgerEntries(c.value.organizationId, {
      from: r.from,
      to: r.to,
      branchId: parsed.value.branchId as BranchId | null,
      includeClosing: parsed.value.includeClosing,
    });
    if (!entries.ok) return entries;
    const days = buildDayBook(entries.value, c.value.currency);
    return ok({
      from: r.from,
      to: r.to,
      days: days.map((d) => ({
        date: d.date,
        total: toMoneyDto(d.total),
        journals: d.journals.map((j) => ({
          journalId: j.journalId,
          journalNumber: j.journalNumber,
          journalDate: j.journalDate,
          narration: j.narration,
          sourceType: j.sourceType,
          sourceId: j.sourceId,
          total: toMoneyDto(j.total),
          lines: j.lines.map(toLedgerEntryDto),
        })),
      })),
    });
  }
}
