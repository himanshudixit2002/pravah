import { Money, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { reconciliationOutcome, type Reconciliation } from '../domain/bank';
import { isoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type BankAccountId } from '../domain/ids';
import {
  ReconcileInputSchema,
  type ReconcileInput,
  type ReconciliationDto,
} from '../contracts/banking';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toReconciliationDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'bankAccounts' | 'statements' | 'reports' | 'ids' | 'entitlements'
>;

/**
 * Closing-balance check (`bank.reconcile`, `accounting.full`): the ledger balance of the bank's
 * account as of the statement date against the statement's closing balance. Any difference, or any
 * unmatched line up to that date, keeps the reconciliation `unbalanced`. Each run is kept as history.
 */
export class ReconcileUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ReconcileInput, ctx: ActorContext): AsyncResult<ReconciliationDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ReconcileInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const found = await this.deps.bankAccounts.findById(
      orgId.value,
      p.bankAccountId as BankAccountId,
    );
    if (!found.ok) return found;
    const bank = found.value;
    if (bank === null)
      return err(AccountingErrors.BankAccountNotFound({ bankAccountId: p.bankAccountId }));
    const statementBalance = Money.fromJSON(p.statementBalance);
    if (statementBalance.currency.code !== bank.currency)
      return err(AccountingErrors.CurrencyMismatch({ currency: statementBalance.currency.code }));
    const statementDate = isoDate(p.statementDate);
    const balances = await this.deps.reports.accountBalances(orgId.value, {
      from: null,
      to: statementDate,
      branchId: null,
      includeClosing: true,
    });
    if (!balances.ok) return balances;
    const row = balances.value.find((b) => b.accountId === bank.accountId);
    const ledgerBalance =
      row === undefined
        ? Money.zero(bank.currency)
        : row.openingDebit.add(row.debit).subtract(row.openingCredit).subtract(row.credit);
    const unmatched = await this.deps.statements.listLines(orgId.value, bank.id, {
      status: 'unmatched',
      to: statementDate,
    });
    if (!unmatched.ok) return unmatched;
    const outcome = reconciliationOutcome(statementBalance, ledgerBalance);
    const balanced = outcome.status === 'balanced' && unmatched.value.length === 0;
    const reconciliation: Reconciliation = {
      id: this.deps.ids.next<'ReconciliationId'>(),
      organizationId: orgId.value,
      bankAccountId: bank.id,
      statementDate,
      statementBalance,
      ledgerBalance,
      difference: outcome.difference,
      status: balanced ? 'balanced' : 'unbalanced',
      completedAt: balanced ? ctx.clock.now() : null,
      createdAt: ctx.clock.now(),
    };
    const saved = await this.deps.statements.createReconciliation(reconciliation);
    if (!saved.ok) return saved;
    return ok(toReconciliationDto(saved.value, unmatched.value.length));
  }
}
