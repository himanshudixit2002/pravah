import { Money, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { AccountingErrors } from '../domain/errors';
import { type AccountId, type BankAccountId, type ReconciliationRuleId } from '../domain/ids';
import {
  validateRulePattern,
  validateRuleTerms,
  type ReconciliationRule,
} from '../domain/reconciliation-rule';
import {
  SaveReconciliationRuleInputSchema,
  type ReconciliationRuleDto,
  type SaveReconciliationRuleInput,
} from '../contracts/banking';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toRuleDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'bankAccounts' | 'statements' | 'settings' | 'ids' | 'entitlements'
>;

/** Creates or updates a categorisation rule (`bank.reconcile`, `accounting.full`). */
export class SaveReconciliationRuleUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: SaveReconciliationRuleInput,
    ctx: ActorContext,
  ): AsyncResult<ReconciliationRuleDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SaveReconciliationRuleInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const pattern = validateRulePattern(p.pattern, p.matchType);
    if (!pattern.ok) return pattern;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const currency = settings.value.currency;
    const terms = {
      amount: p.amount === null ? null : Money.fromJSON(p.amount),
      amountTolerance:
        p.amountTolerance === null ? Money.zero(currency) : Money.fromJSON(p.amountTolerance),
      partyType: p.partyType,
      partyId: p.partyId,
    };
    const valid = validateRuleTerms(terms);
    if (!valid.ok) return valid;
    const account = await this.deps.accounts.findById(orgId.value, p.accountId as AccountId);
    if (!account.ok) return account;
    if (!account.value?.isActive)
      return err(AccountingErrors.AccountNotFound({ accountId: p.accountId }));
    if (p.bankAccountId !== null) {
      const bank = await this.deps.bankAccounts.findById(
        orgId.value,
        p.bankAccountId as BankAccountId,
      );
      if (!bank.ok) return bank;
      if (bank.value === null)
        return err(AccountingErrors.BankAccountNotFound({ bankAccountId: p.bankAccountId }));
    }
    let version = 1;
    if (p.id !== undefined) {
      const rules = await this.deps.statements.listRules(orgId.value);
      if (!rules.ok) return rules;
      const existing = rules.value.find((r) => r.id === p.id);
      if (!existing)
        return err(AccountingErrors.ReconciliationRuleInvalid({ id: p.id, reason: 'not found' }));
      version = existing.version;
    }
    const rule: ReconciliationRule = {
      id: (p.id ?? this.deps.ids.next()) as ReconciliationRuleId,
      organizationId: orgId.value,
      bankAccountId: p.bankAccountId as BankAccountId | null,
      pattern: pattern.value,
      matchType: p.matchType,
      amount: terms.amount,
      amountTolerance: terms.amountTolerance,
      direction: p.direction,
      accountId: account.value.id,
      partyType: p.partyType,
      partyId: p.partyId,
      priority: p.priority,
      isActive: p.isActive,
      version,
    };
    const saved = await this.deps.statements.saveRule(rule);
    if (!saved.ok) return saved;
    return ok(toRuleDto(saved.value));
  }
}
