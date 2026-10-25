import { Money, err, ok, type ActorContext, type AsyncResult, type BranchId } from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { type AccountId } from '../../domain/ids';
import { buildGeneralLedger } from '../../domain/reports';
import {
  GeneralLedgerInputSchema,
  type GeneralLedgerDto,
  type GeneralLedgerInput,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { toLedgerEntryDto, toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { balanceQuery, range, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

/** One account's entries with a running balance; every line links back to its journal. */
export class GetGeneralLedgerQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: GeneralLedgerInput, ctx: ActorContext): AsyncResult<GeneralLedgerDto> {
    const parsed = parseInput(GeneralLedgerInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const account = c.value.accounts.find((a) => a.id === (parsed.value.accountId as AccountId));
    if (!account)
      return err(AccountingErrors.AccountNotFound({ accountId: parsed.value.accountId }));
    const r = range(parsed.value);
    const balances = await this.deps.reports.accountBalances(
      c.value.organizationId,
      balanceQuery(parsed.value),
    );
    if (!balances.ok) return balances;
    const opening = balances.value.find((b) => b.accountId === account.id);
    const entries = await this.deps.reports.ledgerEntries(c.value.organizationId, {
      accountId: account.id,
      from: r.from,
      to: r.to,
      branchId: parsed.value.branchId as BranchId | null,
      includeClosing: parsed.value.includeClosing,
    });
    if (!entries.ok) return entries;
    const gl = buildGeneralLedger(
      account.id,
      account.type,
      {
        debit: opening?.openingDebit ?? Money.zero(c.value.currency),
        credit: opening?.openingCredit ?? Money.zero(c.value.currency),
      },
      entries.value,
      r,
      c.value.currency,
    );
    return ok({
      accountId: gl.accountId,
      from: gl.from,
      to: gl.to,
      openingBalance: toMoneyDto(gl.openingBalance),
      lines: gl.lines.map((l) => ({
        entry: toLedgerEntryDto(l.entry),
        runningBalance: toMoneyDto(l.runningBalance),
      })),
      totalDebit: toMoneyDto(gl.totalDebit),
      totalCredit: toMoneyDto(gl.totalCredit),
      closingBalance: toMoneyDto(gl.closingBalance),
    });
  }
}
