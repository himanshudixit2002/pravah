import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type BankStatementLine } from '../domain/bank';
import { AccountingErrors } from '../domain/errors';
import { type BankAccountId } from '../domain/ids';
import { applyReconciliationRules } from '../domain/reconciliation-rule';
import {
  AutoCategorizeInputSchema,
  type AutoCategorizeInput,
  type AutoCategorizeOutput,
} from '../contracts/banking';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toStatementLineDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'bankAccounts' | 'statements' | 'entitlements'>;

/**
 * Suggests a category account and counterparty for every unmatched line using the reconciliation
 * rules (`bank.reconcile`, `accounting.full`). Suggestions only: nothing posts until the line is
 * categorised with `MatchStatementLine`.
 */
export class AutoCategorizeUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: AutoCategorizeInput, ctx: ActorContext): AsyncResult<AutoCategorizeOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AutoCategorizeInputSchema, input);
    if (!parsed.ok) return parsed;
    const bank = await this.deps.bankAccounts.findById(
      orgId.value,
      parsed.value.bankAccountId as BankAccountId,
    );
    if (!bank.ok) return bank;
    if (bank.value === null)
      return err(
        AccountingErrors.BankAccountNotFound({ bankAccountId: parsed.value.bankAccountId }),
      );
    const rules = await this.deps.statements.listRules(orgId.value);
    if (!rules.ok) return rules;
    const lines = await this.deps.statements.listLines(orgId.value, bank.value.id, {
      status: 'unmatched',
    });
    if (!lines.ok) return lines;
    const updated: BankStatementLine[] = [];
    for (const line of lines.value) {
      const rule = applyReconciliationRules(rules.value, line);
      if (rule === null) continue;
      const unchanged =
        rule.accountId === line.categoryAccountId &&
        rule.partyType === line.partyType &&
        rule.partyId === line.partyId;
      if (unchanged) continue;
      const saved = await this.deps.statements.setCategory(line, {
        accountId: rule.accountId,
        partyType: rule.partyType,
        partyId: rule.partyId,
      });
      if (!saved.ok) return saved;
      updated.push(saved.value);
    }
    return ok({ categorized: updated.length, lines: updated.map(toStatementLineDto) });
  }
}
