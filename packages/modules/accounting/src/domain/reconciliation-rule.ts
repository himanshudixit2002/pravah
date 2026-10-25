import { err, ok, type Money, type OrganizationId, type Result } from '@pravah/kernel';
import { AccountingErrors } from './errors';
import { type AccountId, type BankAccountId, type ReconciliationRuleId } from './ids';
import { PARTY_TYPES, type PartyType } from './journal-line';

export const RULE_MATCH_TYPES = ['contains', 'regex'] as const;
export type RuleMatchType = (typeof RULE_MATCH_TYPES)[number];

/** Statement side a rule applies to: `debit` is money out (withdrawal), `credit` is money in. */
export const RULE_DIRECTIONS = ['debit', 'credit'] as const;
export type RuleDirection = (typeof RULE_DIRECTIONS)[number];

/**
 * Auto-categorisation rule: a statement line whose narration matches `pattern` (and, when set, whose
 * amount is within `amount ± amountTolerance` and whose side is `direction`) is categorised to
 * `accountId` and attributed to the counterparty (`partyType` / `partyId`) when one is named.
 */
export interface ReconciliationRule {
  readonly id: ReconciliationRuleId;
  readonly organizationId: OrganizationId;
  /** `null` applies to every bank account; specific rules win over generic ones. */
  readonly bankAccountId: BankAccountId | null;
  readonly pattern: string;
  readonly matchType: RuleMatchType;
  readonly amount: Money | null;
  readonly amountTolerance: Money;
  readonly direction: RuleDirection | null;
  readonly accountId: AccountId;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
  /** Lower runs first. */
  readonly priority: number;
  readonly isActive: boolean;
  readonly version: number;
}

/** The facts of a statement line a rule looks at. */
export interface RuleSubject {
  readonly bankAccountId: BankAccountId;
  readonly narration: string;
  readonly debit: Money;
  readonly credit: Money;
}

export const MAX_RULE_PATTERN_LENGTH = 200;

export function validateRulePattern(pattern: string, matchType: RuleMatchType): Result<string> {
  const trimmed = pattern.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_RULE_PATTERN_LENGTH)
    return err(AccountingErrors.ReconciliationRuleInvalid({ pattern }));
  if (matchType === 'regex') {
    try {
      new RegExp(trimmed, 'i');
    } catch {
      return err(AccountingErrors.ReconciliationRuleInvalid({ pattern, reason: 'bad regex' }));
    }
  }
  return ok(trimmed);
}

/** Validates the amount window and the counterparty of a rule (the pattern has its own check). */
export function validateRuleTerms(terms: {
  readonly amount: Money | null;
  readonly amountTolerance: Money;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
}): Result<void> {
  if (terms.amount !== null && !terms.amount.isPositive())
    return err(AccountingErrors.ReconciliationRuleInvalid({ field: 'amount' }));
  if (terms.amountTolerance.isNegative())
    return err(AccountingErrors.ReconciliationRuleInvalid({ field: 'amountTolerance' }));
  if (terms.partyId !== null && terms.partyType === null)
    return err(AccountingErrors.ReconciliationRuleInvalid({ field: 'partyType' }));
  if (terms.partyType !== null && !(PARTY_TYPES as readonly string[]).includes(terms.partyType))
    return err(AccountingErrors.ReconciliationRuleInvalid({ field: 'partyType' }));
  return ok();
}

function narrationMatches(rule: ReconciliationRule, narration: string): boolean {
  if (rule.matchType === 'contains') {
    return narration.toLowerCase().includes(rule.pattern.toLowerCase());
  }
  try {
    return new RegExp(rule.pattern, 'i').test(narration);
  } catch {
    return false;
  }
}

/** Money out is the debit column of a bank statement, money in the credit column. */
export function lineDirection(subject: Pick<RuleSubject, 'debit' | 'credit'>): RuleDirection {
  return subject.debit.isPositive() ? 'debit' : 'credit';
}

export function lineAmount(subject: Pick<RuleSubject, 'debit' | 'credit'>): Money {
  return subject.debit.isPositive() ? subject.debit : subject.credit;
}

export function ruleMatches(
  rule: ReconciliationRule,
  subject: Omit<RuleSubject, 'bankAccountId'>,
): boolean {
  if (!narrationMatches(rule, subject.narration)) return false;
  if (rule.direction !== null && lineDirection(subject) !== rule.direction) return false;
  if (rule.amount === null) return true;
  const amount = lineAmount(subject);
  if (amount.currency.code !== rule.amount.currency.code) return false;
  return amount.subtract(rule.amount).abs().lessThanOrEqual(rule.amountTolerance);
}

/**
 * Rule precedence: rules for this bank account before generic ones, then ascending priority, then
 * the oldest rule (stable order of the input). The first matching rule categorises the line.
 */
export function applyReconciliationRules(
  rules: readonly ReconciliationRule[],
  subject: RuleSubject,
): ReconciliationRule | null {
  const ordered = rules
    .map((rule, index) => ({ rule, index }))
    .filter(
      ({ rule }) =>
        rule.isActive &&
        (rule.bankAccountId === null || rule.bankAccountId === subject.bankAccountId),
    )
    .sort((a, b) => {
      const specificity =
        Number(b.rule.bankAccountId !== null) - Number(a.rule.bankAccountId !== null);
      if (specificity !== 0) return specificity;
      if (a.rule.priority !== b.rule.priority) return a.rule.priority - b.rule.priority;
      return a.index - b.index;
    });
  return ordered.find(({ rule }) => ruleMatches(rule, subject))?.rule ?? null;
}
