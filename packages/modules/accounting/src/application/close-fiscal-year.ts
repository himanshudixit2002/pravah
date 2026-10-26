import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { AccountingErrors } from '../domain/errors';
import { closingEntries } from '../domain/fiscal-close';
import { type FiscalYearId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { nextFiscalYearBounds, periodContaining, transitionFiscalYear } from '../domain/period';
import {
  CloseFiscalYearInputSchema,
  type CloseFiscalYearInput,
  type CloseFiscalYearOutput,
} from '../contracts/periods';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toFiscalYearDto, toJournalDto } from './dto';
import { journalPostedEvent, periodLockedEvent, publishAll } from './events';
import { loadLedgerContext } from './ledger-context';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'periods'
  | 'reports'
  | 'publisher'
  | 'ids'
  | 'entitlements'
>;

/**
 * Year-end (`period.lock`, `accounting.full`): posts the closing journal (income and expenses into
 * retained earnings) on the last day, even into a locked final month, locks every period, marks the
 * year closed and opens the next year. Balance-sheet balances carry forward by nature (the ledger is
 * continuous), so they are the next year's opening balances; the P&L accounts start the new year at
 * zero. Years close in order, so each result reaches retained earnings exactly once. The database
 * builds the closing lines itself and verifies the P&L nets to zero before it closes the year.
 */
export class CloseFiscalYearUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: CloseFiscalYearInput,
    ctx: ActorContext,
  ): AsyncResult<CloseFiscalYearOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.lockPeriod, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CloseFiscalYearInputSchema, input);
    if (!parsed.ok) return parsed;
    const fy = await this.deps.periods.findFiscalYear(
      orgId.value,
      parsed.value.fiscalYearId as FiscalYearId,
    );
    if (!fy.ok) return fy;
    if (fy.value === null)
      return err(AccountingErrors.FiscalYearNotFound({ fiscalYearId: parsed.value.fiscalYearId }));
    const year = fy.value;
    if (!transitionFiscalYear(year.status, 'close').ok)
      return err(AccountingErrors.FiscalYearClosed({ fiscalYearId: year.id }));
    const years = await this.deps.periods.listFiscalYears(orgId.value);
    if (!years.ok) return years;
    const earlierOpen = years.value.find((y) => y.status === 'open' && y.endDate < year.startDate);
    if (earlierOpen !== undefined)
      return err(
        AccountingErrors.PreviousYearOpen({
          fiscalYearId: earlierOpen.id,
          label: earlierOpen.label,
        }),
      );
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const periods = await this.deps.periods.listPeriods(orgId.value, year.id);
    if (!periods.ok) return periods;
    const closingPeriod = periodContaining(periods.value, year.endDate);
    if (closingPeriod === null) return err(AccountingErrors.PeriodNotFound({ date: year.endDate }));
    const balances = await this.deps.reports.accountBalances(orgId.value, {
      from: null,
      to: year.endDate,
      branchId: null,
      includeClosing: true,
    });
    if (!balances.ok) return balances;
    const closing = closingEntries(
      context.value.accounts,
      balances.value,
      context.value.mapping,
      context.value.settings.currency,
    );
    if (!closing.ok) return closing;
    let journal: Journal | null = null;
    if (closing.value.lines.length > 0) {
      const created = Journal.create({
        id: this.deps.ids.next<'JournalId'>(),
        organizationId: orgId.value,
        journalDate: year.endDate,
        narration: `Closing entries for ${year.label}`,
        lines: closing.value.lines,
        currency: context.value.settings.currency,
        sourceType: JOURNAL_SOURCE_TYPES.closing,
        sourceId: year.id,
        createdBy: ctx.actorId,
        createdAt: ctx.clock.now(),
      });
      if (!created.ok) return created;
      journal = created.value;
    }
    const lockedBefore = new Set(
      periods.value.filter((p) => p.status === 'locked').map((p) => p.id),
    );
    const closed = await this.deps.periods.closeFiscalYear({
      fiscalYear: year,
      closingJournal: journal,
      closingPeriodId: closingPeriod.id,
      nextYear: nextFiscalYearBounds(
        year,
        context.value.settings.fiscalYearStartMonth,
        years.value,
      ),
      by: ctx.actorId,
      at: ctx.clock.now(),
      correlationId: ctx.correlationId,
    });
    if (!closed.ok) return closed;
    const meta = {
      ids: this.deps.ids,
      clock: ctx.clock,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    };
    const after = await this.deps.periods.listPeriods(orgId.value, year.id);
    const newlyLocked = after.ok
      ? after.value.filter((p) => p.status === 'locked' && !lockedBefore.has(p.id))
      : [];
    await publishAll(this.deps.publisher, [
      ...(closed.value.closingJournal === null
        ? []
        : [journalPostedEvent(closed.value.closingJournal, meta)]),
      ...newlyLocked.map((p) => periodLockedEvent(p, meta)),
    ]);
    return ok({
      fiscalYear: toFiscalYearDto(closed.value.fiscalYear),
      closingJournal:
        closed.value.closingJournal === null ? null : toJournalDto(closed.value.closingJournal),
      nextFiscalYear: toFiscalYearDto(closed.value.nextFiscalYear),
    });
  }
}
