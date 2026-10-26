import {
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type BankAccount } from '../../domain/bank';
import { isoDate, toIsoDate, type IsoDate } from '../../domain/dates';
import {
  AccountingStatusInputSchema,
  type AccountingStatusDto,
  type AccountingStatusInput,
} from '../../contracts/reports';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { parseInput } from '../validate';

type Deps = Pick<
  AccountingDeps,
  'journals' | 'periods' | 'bankAccounts' | 'statements' | 'settings'
>;

/** How many journals of one status exist (pages of 100 until the cursor runs out). */
async function countJournals(
  deps: Deps,
  organizationId: OrganizationId,
  status: 'draft' | 'pending_approval',
): AsyncResult<number> {
  let total = 0;
  let cursor: string | undefined;
  do {
    const page = await deps.journals.list(
      organizationId,
      { status },
      cursor === undefined ? { limit: 100 } : { limit: 100, cursor },
    );
    if (!page.ok) return page;
    total += page.value.items.length;
    cursor = page.value.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return ok(total);
}

/**
 * The flags of the accountant workspace for one client: journals waiting for a checker, past
 * periods still open, and per bank account the unmatched statement lines and the last
 * reconciliation (`ledger.view` or platform admin).
 */
export class GetAccountingStatusQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: AccountingStatusInput, ctx: ActorContext): AsyncResult<AccountingStatusDto> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AccountingStatusInputSchema, input);
    if (!parsed.ok) return parsed;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const asOf =
      parsed.value.asOf === undefined
        ? toIsoDate(ctx.clock.now(), settings.value.timeZone)
        : isoDate(parsed.value.asOf);
    const pending = await countJournals(this.deps, orgId.value, 'pending_approval');
    if (!pending.ok) return pending;
    const drafts = await countJournals(this.deps, orgId.value, 'draft');
    if (!drafts.ok) return drafts;
    const periods = await this.deps.periods.listPeriods(orgId.value);
    if (!periods.ok) return periods;
    const unlockedPast = periods.value.filter((p) => p.status === 'open' && p.endDate < asOf);
    const banks = await this.deps.bankAccounts.list(orgId.value);
    if (!banks.ok) return banks;
    const bankRows: AccountingStatusDto['bankAccounts'][number][] = [];
    for (const bank of banks.value) {
      const row = await this.bankRow(orgId.value, bank, asOf);
      if (!row.ok) return row;
      bankRows.push(row.value);
    }
    return ok({
      asOf,
      pendingApprovals: pending.value,
      draftJournals: drafts.value,
      unlockedPastPeriods: unlockedPast.length,
      oldestUnlockedPeriodStart: unlockedPast[0]?.startDate ?? null,
      bankAccounts: bankRows,
    });
  }

  private async bankRow(
    organizationId: OrganizationId,
    bank: BankAccount,
    asOf: IsoDate,
  ): AsyncResult<AccountingStatusDto['bankAccounts'][number]> {
    const unmatched = await this.deps.statements.listLines(organizationId, bank.id, {
      status: 'unmatched',
      to: asOf,
    });
    if (!unmatched.ok) return unmatched;
    const runs = await this.deps.statements.listReconciliations(organizationId, bank.id);
    if (!runs.ok) return runs;
    const last = runs.value[0] ?? null;
    return ok({
      bankAccountId: bank.id,
      name: bank.name,
      unmatchedLines: unmatched.value.length,
      lastReconciledDate: last?.statementDate ?? null,
      lastReconciliationBalanced: last === null ? null : last.status === 'balanced',
    });
  }
}
