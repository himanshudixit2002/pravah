import { err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { categorizationSourceId, type BankStatementLine } from '../domain/bank';
import { toIsoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import {
  type AccountId,
  type JournalId,
  type PaymentId,
  type StatementLineId,
} from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { credit, debit, type PartyType } from '../domain/journal-line';
import { type MatchStatementLineCommand } from '../domain/ports';
import { lineAmount, lineDirection } from '../domain/reconciliation-rule';
import {
  MatchStatementLineInputSchema,
  type MatchStatementLineInput,
  type MatchStatementLineOutput,
} from '../contracts/banking';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto, toStatementLineDto } from './dto';
import { loadLedgerContext } from './ledger-context';
import { publishPosted, resolveOpenPeriod } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'statements'
  | 'journals'
  | 'periods'
  | 'publisher'
  | 'ids'
  | 'entitlements'
>;
type Parsed = ReturnType<typeof MatchStatementLineInputSchema.parse>;

/**
 * Settles one statement line (`bank.reconcile`, `accounting.full`): match it to a posted journal
 * that moves the bank account or to a recorded payment, categorise it (posts Dr category / Cr bank
 * for money out, the mirror for money in), exclude it (bank noise), or undo any of those. Undoing a
 * categorisation reverses its journal in the same transaction, so the bank ledger never double counts.
 */
export class MatchStatementLineUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: MatchStatementLineInput,
    ctx: ActorContext,
  ): AsyncResult<MatchStatementLineOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(MatchStatementLineInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const found = await this.deps.statements.findLine(orgId.value, p.lineId as StatementLineId);
    if (!found.ok) return found;
    const line = found.value;
    if (line === null) return err(AccountingErrors.StatementLineNotFound({ lineId: p.lineId }));
    if (p.action !== 'unmatch' && line.status !== 'unmatched')
      return err(
        AccountingErrors.StatementLineAlreadyMatched({ lineId: line.id, status: line.status }),
      );
    const prepared = await this.prepare(orgId.value, line, p, ctx);
    if (!prepared.ok) return prepared;
    const matched = await this.deps.statements.match(prepared.value);
    if (!matched.ok) return matched;
    if (matched.value.journal !== null) await publishPosted(this.deps, matched.value.journal, ctx);
    return ok({
      line: toStatementLineDto(matched.value.line),
      journal: matched.value.journal === null ? null : toJournalDto(matched.value.journal),
    });
  }

  private async prepare(
    orgId: OrganizationId,
    line: BankStatementLine,
    p: Parsed,
    ctx: ActorContext,
  ): AsyncResult<MatchStatementLineCommand> {
    const base: MatchStatementLineCommand = {
      line,
      action: p.action,
      journalId: null,
      paymentId: null,
      category: null,
      journal: null,
      posting: null,
    };
    switch (p.action) {
      case 'match_journal':
        return this.matchJournal(orgId, line, p.journalId as JournalId, base);
      case 'match_payment':
        return ok({ ...base, paymentId: p.paymentId as PaymentId });
      case 'categorize':
        return this.categorize(orgId, line, p, ctx, base);
      case 'exclude':
        return ok(base);
      case 'unmatch':
        return this.unmatch(orgId, line, ctx, base);
    }
  }

  /** A matched journal must be posted and move this bank account's ledger account. */
  private async matchJournal(
    orgId: OrganizationId,
    line: BankStatementLine,
    journalId: JournalId,
    base: MatchStatementLineCommand,
  ): AsyncResult<MatchStatementLineCommand> {
    const journal = await this.deps.journals.findById(orgId, journalId);
    if (!journal.ok) return journal;
    if (journal.value?.status !== 'posted')
      return err(AccountingErrors.JournalNotFound({ journalId }));
    const bank = await this.deps.bankAccounts.findById(orgId, line.bankAccountId);
    if (!bank.ok) return bank;
    const movesBank = journal.value.lines.some((l) => l.accountId === bank.value?.accountId);
    if (!movesBank)
      return err(AccountingErrors.StatementMatchInvalid({ journalId, lineId: line.id }));
    return ok({ ...base, journalId });
  }

  /** Money out: Dr category / Cr bank. Money in: Dr bank / Cr category. Dated on the statement line. */
  private async categorize(
    orgId: OrganizationId,
    line: BankStatementLine,
    p: Extract<Parsed, { action: 'categorize' }>,
    ctx: ActorContext,
    base: MatchStatementLineCommand,
  ): AsyncResult<MatchStatementLineCommand> {
    const context = await loadLedgerContext(this.deps, orgId);
    if (!context.ok) return context;
    const category = context.value.byId.get(p.categoryAccountId as AccountId);
    if (!category?.isActive)
      return err(AccountingErrors.AccountNotFound({ accountId: p.categoryAccountId }));
    const bank = context.value.bankAccounts.find((b) => b.id === line.bankAccountId);
    if (!bank)
      return err(AccountingErrors.BankAccountNotFound({ bankAccountId: line.bankAccountId }));
    // An explicit counterparty (or an explicit `null`) wins over the rule's suggestion on the line.
    const explicit = p.partyType !== undefined;
    const partyType: PartyType | null = explicit ? (p.partyType ?? null) : line.partyType;
    const partyId = explicit ? (p.partyId ?? null) : line.partyId;
    const party = partyType === null || partyId === null ? {} : { partyType, partyId };
    const amount = lineAmount(line);
    const journalId = this.deps.ids.next<'JournalId'>();
    const journal = Journal.create({
      id: journalId,
      organizationId: orgId,
      journalDate: line.txnDate,
      narration: (p.narration ?? (line.narration.trim() || 'Bank statement line')).slice(0, 500),
      lines:
        lineDirection(line) === 'debit'
          ? [debit(category.id, amount, party), credit(bank.accountId, amount)]
          : [debit(bank.accountId, amount), credit(category.id, amount, party)],
      currency: bank.currency,
      sourceType: JOURNAL_SOURCE_TYPES.statement,
      sourceId: categorizationSourceId(line.id, journalId),
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!journal.ok) return journal;
    const resolved = await resolveOpenPeriod(
      this.deps,
      orgId,
      line.txnDate,
      context.value.settings.fiscalYearStartMonth,
      ctx,
    );
    if (!resolved.ok) return resolved;
    return ok({
      ...base,
      category: {
        accountId: category.id,
        partyType: party.partyType ?? null,
        partyId: party.partyId ?? null,
      },
      journal: journal.value,
      posting: resolved.value.options,
    });
  }

  /** Clears the match; a categorisation journal is reversed (dated today) in the same transaction. */
  private async unmatch(
    orgId: OrganizationId,
    line: BankStatementLine,
    ctx: ActorContext,
    base: MatchStatementLineCommand,
  ): AsyncResult<MatchStatementLineCommand> {
    if (line.matchedJournalId === null) return ok(base);
    const matched = await this.deps.journals.findById(orgId, line.matchedJournalId);
    if (!matched.ok) return matched;
    const journal = matched.value;
    const ownedByLine =
      journal?.sourceType === JOURNAL_SOURCE_TYPES.statement &&
      (journal.sourceId ?? '').startsWith(`${line.id}:`) &&
      journal.status === 'posted';
    if (!ownedByLine) return ok(base);
    const settings = await this.deps.settings.get(orgId);
    if (!settings.ok) return settings;
    const date = toIsoDate(ctx.clock.now(), settings.value.timeZone);
    const reversal = journal.reverse({
      id: this.deps.ids.next<'JournalId'>(),
      journalDate: date,
      reason: 'statement line unmatched',
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!reversal.ok) return reversal;
    const resolved = await resolveOpenPeriod(
      this.deps,
      orgId,
      date,
      settings.value.fiscalYearStartMonth,
      ctx,
    );
    if (!resolved.ok) return resolved;
    return ok({ ...base, journal: reversal.value, posting: resolved.value.options });
  }
}
