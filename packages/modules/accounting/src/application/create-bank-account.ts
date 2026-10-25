import { Money, err, ok, type ActorContext, type AsyncResult, type Result } from '@pravah/kernel';
import { validateNewAccount } from '../domain/account';
import { maskAccountNumber } from '../domain/bank';
import { isoDate, toIsoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type AccountId, type BankAccountId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { credit, debit } from '../domain/journal-line';
import { type NewAccountRecord, type PostJournalOptions } from '../domain/ports';
import {
  CreateBankAccountInputSchema,
  type BankAccountDto,
  type CreateBankAccountInput,
} from '../contracts/banking';
import { PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toBankAccountDto } from './dto';
import { loadLedgerContext, type LedgerContext } from './ledger-context';
import { publishPosted, resolveOpenPeriod } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'settings' | 'bankAccounts' | 'periods' | 'publisher' | 'ids' | 'entitlements'
>;
type Parsed = ReturnType<typeof CreateBankAccountInputSchema.parse>;

/**
 * Bank, UPI or petty-cash account (`bank.reconcile`, every plan: receipts and expenses need
 * somewhere to land). Links an existing bank/cash ledger account or creates one; a non-zero
 * opening balance posts against Opening Balance Equity in the same transaction.
 */
export class CreateBankAccountUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateBankAccountInput, ctx: ActorContext): AsyncResult<BankAccountDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, null);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateBankAccountInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const ledger = this.ledgerAccount(context.value, p);
    if (!ledger.ok) return ledger;
    const accountId = ledger.value.accountId;
    const opening =
      p.openingBalance === undefined ? Money.zero(p.currency) : Money.fromJSON(p.openingBalance);
    const bankAccountId = this.deps.ids.next<'BankAccountId'>();
    let openingJournal: Journal | null = null;
    let posting: PostJournalOptions | null = null;
    if (!opening.isZero()) {
      const equity = context.value.mapping.require('opening_balance_equity');
      if (!equity.ok) return equity;
      const date =
        p.openingBalanceDate === undefined
          ? toIsoDate(ctx.clock.now(), context.value.settings.timeZone)
          : isoDate(p.openingBalanceDate);
      const journal = Journal.create({
        id: this.deps.ids.next<'JournalId'>(),
        organizationId: orgId.value,
        journalDate: date,
        narration: `Opening balance of ${p.name}`,
        lines: opening.isPositive()
          ? [debit(accountId, opening), credit(equity.value, opening)]
          : [credit(accountId, opening.abs()), debit(equity.value, opening.abs())],
        currency: p.currency,
        sourceType: JOURNAL_SOURCE_TYPES.openingBalance,
        sourceId: openingSourceId(bankAccountId),
        createdBy: ctx.actorId,
        createdAt: ctx.clock.now(),
      });
      if (!journal.ok) return journal;
      const resolved = await resolveOpenPeriod(
        this.deps,
        orgId.value,
        date,
        context.value.settings.fiscalYearStartMonth,
        ctx,
      );
      if (!resolved.ok) return resolved;
      openingJournal = journal.value;
      posting = resolved.value.options;
    }
    const created = await this.deps.bankAccounts.create({
      bankAccount: {
        id: bankAccountId,
        organizationId: orgId.value,
        accountId,
        name: p.name,
        bankName: p.bankName,
        accountNumberMasked: maskAccountNumber(p.accountNumber),
        ifsc: p.ifsc,
        upiId: p.upiId,
        openingBalance: opening,
        currency: p.currency,
        isPettyCash: p.isPettyCash,
      },
      ledgerAccount: ledger.value.record,
      openingJournal,
      posting,
    });
    if (!created.ok) return created;
    if (openingJournal !== null) await publishPosted(this.deps, openingJournal, ctx);
    return ok(toBankAccountDto(created.value));
  }

  /** Reuses a free bank/cash ledger account, or prepares a new one under the bank or cash group. */
  private ledgerAccount(
    context: LedgerContext,
    p: Parsed,
  ): Result<{ accountId: AccountId; record: NewAccountRecord | null }> {
    if (p.accountId !== null) {
      const existing = context.byId.get(p.accountId as AccountId);
      if (!existing?.isActive)
        return err(AccountingErrors.AccountNotFound({ accountId: p.accountId }));
      if (!existing.isBank && !existing.isCash)
        return err(
          AccountingErrors.InvalidAccount({
            field: 'accountId',
            reason: 'not a bank or cash account',
          }),
        );
      const taken = context.bankAccounts.find((b) => b.accountId === existing.id);
      if (taken)
        return err(
          AccountingErrors.InvalidAccount({
            field: 'accountId',
            reason: 'already linked',
            bankAccountId: taken.id,
          }),
        );
      return ok({ accountId: existing.id, record: null });
    }
    const code =
      p.accountCode ??
      nextBankCode(
        context.accounts.map((a) => a.code),
        p.isPettyCash,
      );
    if (context.accounts.some((a) => a.code === code))
      return err(AccountingErrors.AccountCodeExists({ code }));
    const validated = validateNewAccount({
      organizationId: context.organizationId,
      code,
      name: p.name,
      type: 'asset',
      groupKey: p.isPettyCash ? 'cash' : 'bank',
      isBank: !p.isPettyCash,
      isCash: p.isPettyCash,
      currency: p.currency,
    });
    if (!validated.ok) return validated;
    const record = { id: this.deps.ids.next<'AccountId'>(), ...validated.value };
    return ok({ accountId: record.id, record });
  }
}

/** Source id of a bank account's opening balance journal (one per bank account). */
export function openingSourceId(bankAccountId: BankAccountId): string {
  return `bank:${bankAccountId}`;
}

/** Bank accounts take 1101, 1102, ...; petty cash 1011, 1012, ... (next free code). */
function nextBankCode(existing: readonly string[], pettyCash: boolean): string {
  const base = pettyCash ? 1011 : 1101;
  const taken = new Set(existing);
  for (let n = base; n < base + 89; n += 1) if (!taken.has(String(n))) return String(n);
  return `${base}-${existing.length}`;
}
