import { Money, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type AccountId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { buildOpeningBalanceLines } from '../domain/opening-balance';
import {
  ImportOpeningBalancesInputSchema,
  type ImportOpeningBalancesInput,
  type JournalDto,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { loadLedgerContext } from './ledger-context';
import { postJournal } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'journals'
  | 'periods'
  | 'reports'
  | 'publisher'
  | 'ids'
  | 'entitlements'
>;

/**
 * Brings balances from the previous books (`ledger.post`, `accounting.full`). The journal is dated
 * `asOf`, balanced against Opening Balance Equity, and refused once any journal has been posted on
 * or before that date, so it cannot silently double the opening figures. Idempotent per `asOf`.
 */
export class ImportOpeningBalancesUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ImportOpeningBalancesInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ImportOpeningBalancesInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = isoDate(parsed.value.asOf);
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const earlier = await this.deps.journals.findBySource(
      orgId.value,
      JOURNAL_SOURCE_TYPES.openingBalance,
      asOf,
    );
    if (!earlier.ok) return earlier;
    if (earlier.value !== null) return ok(toJournalDto(earlier.value));
    const first = await this.deps.reports.firstJournalDate(orgId.value);
    if (!first.ok) return first;
    if (first.value !== null && first.value <= asOf)
      return err(AccountingErrors.OpeningBalanceInvalid({ asOf, firstJournalDate: first.value }));
    const lines = buildOpeningBalanceLines(
      parsed.value.entries.map((e) => ({
        accountId: e.accountId as AccountId,
        debit: e.debit === null ? null : Money.fromJSON(e.debit),
        credit: e.credit === null ? null : Money.fromJSON(e.credit),
      })),
      context.value.byId,
      context.value.mapping,
      context.value.settings.currency,
    );
    if (!lines.ok) return lines;
    const journal = Journal.create({
      id: this.deps.ids.next<'JournalId'>(),
      organizationId: orgId.value,
      journalDate: asOf,
      narration: `Opening balances as of ${asOf}`,
      lines: lines.value,
      currency: context.value.settings.currency,
      sourceType: JOURNAL_SOURCE_TYPES.openingBalance,
      sourceId: asOf,
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!journal.ok) return journal;
    const posted = await postJournal(
      this.deps,
      journal.value,
      context.value.settings.fiscalYearStartMonth,
      ctx,
    );
    if (!posted.ok) return posted;
    return ok(toJournalDto(posted.value));
  }
}
