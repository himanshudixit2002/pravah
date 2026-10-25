import { Money, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type BankAccountId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { credit, debit } from '../domain/journal-line';
import {
  RecordTransferInputSchema,
  type JournalDto,
  type RecordTransferInput,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { postJournal } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'bankAccounts' | 'settings' | 'journals' | 'periods' | 'publisher' | 'ids' | 'entitlements'
>;

/**
 * Bank-to-bank, bank-to-petty-cash or cash deposit (`ledger.post`, `accounting.full`):
 * Dr destination / Cr source. `idempotencyKey` becomes the source id, so a retry posts once.
 */
export class RecordTransferUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: RecordTransferInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RecordTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const amount = Money.fromJSON(p.amount);
    if (p.fromBankAccountId === p.toBankAccountId || !amount.isPositive())
      return err(
        AccountingErrors.TransferInvalid({ from: p.fromBankAccountId, to: p.toBankAccountId }),
      );
    const from = await this.deps.bankAccounts.findById(
      orgId.value,
      p.fromBankAccountId as BankAccountId,
    );
    if (!from.ok) return from;
    const to = await this.deps.bankAccounts.findById(
      orgId.value,
      p.toBankAccountId as BankAccountId,
    );
    if (!to.ok) return to;
    if (from.value === null)
      return err(AccountingErrors.BankAccountNotFound({ bankAccountId: p.fromBankAccountId }));
    if (to.value === null)
      return err(AccountingErrors.BankAccountNotFound({ bankAccountId: p.toBankAccountId }));
    if (from.value.currency !== amount.currency.code || to.value.currency !== amount.currency.code)
      return err(AccountingErrors.CurrencyMismatch({ currency: amount.currency.code }));
    if (p.idempotencyKey !== undefined) {
      const earlier = await this.deps.journals.findBySource(
        orgId.value,
        JOURNAL_SOURCE_TYPES.transfer,
        p.idempotencyKey,
      );
      if (!earlier.ok) return earlier;
      if (earlier.value !== null) return ok(toJournalDto(earlier.value));
    }
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const journal = Journal.create({
      id: this.deps.ids.next<'JournalId'>(),
      organizationId: orgId.value,
      journalDate: isoDate(p.journalDate),
      narration: p.narration,
      lines: [debit(to.value.accountId, amount), credit(from.value.accountId, amount)],
      currency: amount.currency.code,
      sourceType: JOURNAL_SOURCE_TYPES.transfer,
      sourceId: p.idempotencyKey ?? null,
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!journal.ok) return journal;
    const posted = await postJournal(
      this.deps,
      journal.value,
      settings.value.fiscalYearStartMonth,
      ctx,
    );
    if (!posted.ok) return posted;
    return ok(toJournalDto(posted.value));
  }
}
