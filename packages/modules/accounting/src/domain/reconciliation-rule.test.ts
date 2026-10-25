import { Money, SequentialIdGenerator, asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type BankAccountId } from './ids';
import {
  applyReconciliationRules,
  lineAmount,
  lineDirection,
  ruleMatches,
  validateRulePattern,
  validateRuleTerms,
  type ReconciliationRule,
} from './reconciliation-rule';

const ids = new SequentialIdGenerator();
const bankA = asId<'BankAccountId'>('00000000-0000-4000-8000-0000000000b1') as BankAccountId;
const bankB = asId<'BankAccountId'>('00000000-0000-4000-8000-0000000000b2') as BankAccountId;

function rule(patch: Partial<ReconciliationRule>): ReconciliationRule {
  return {
    id: ids.next<'ReconciliationRuleId'>(),
    organizationId: WELL_KNOWN.organizationA,
    bankAccountId: null,
    pattern: 'swiggy',
    matchType: 'contains',
    amount: null,
    amountTolerance: money.zero(),
    direction: null,
    accountId: ids.next<'AccountId'>(),
    partyType: null,
    partyId: null,
    priority: 100,
    isActive: true,
    version: 1,
    ...patch,
  };
}

const out = (narration: string, major: number) => ({
  narration,
  debit: money.inr(major),
  credit: money.zero(),
});

describe('reconciliation rules', () => {
  it('validates patterns, amount windows and counterparties', () => {
    expect(validateRulePattern('  swiggy ', 'contains')).toEqual({ ok: true, value: 'swiggy' });
    expect(validateRulePattern('', 'contains').ok).toBe(false);
    expect(validateRulePattern('a'.repeat(201), 'contains').ok).toBe(false);
    expect(validateRulePattern('(', 'regex').ok).toBe(false);
    expect(validateRulePattern('^UPI/\\d+', 'regex').ok).toBe(true);
    const terms = { amount: null, amountTolerance: money.zero(), partyType: null, partyId: null };
    expect(validateRuleTerms(terms).ok).toBe(true);
    expect(validateRuleTerms({ ...terms, amount: money.zero() }).ok).toBe(false);
    expect(validateRuleTerms({ ...terms, amountTolerance: money.inr(-1) }).ok).toBe(false);
    expect(validateRuleTerms({ ...terms, partyId: 'v-1' }).ok).toBe(false);
    expect(validateRuleTerms({ ...terms, partyType: 'staff' as never }).ok).toBe(false);
    expect(validateRuleTerms({ ...terms, partyType: 'vendor', partyId: 'v-1' }).ok).toBe(true);
  });

  it('matches on narration, side and amount within the tolerance', () => {
    expect(ruleMatches(rule({ pattern: '[', matchType: 'regex' }), out('anything', 1))).toBe(false);
    expect(ruleMatches(rule({ pattern: 'SWIGGY' }), out('upi/swiggy/123', 1))).toBe(true);
    expect(ruleMatches(rule({ pattern: '^upi', matchType: 'regex' }), out('UPI/swiggy', 1))).toBe(
      true,
    );
    const rent = rule({
      pattern: 'rent',
      amount: money.inr(25_000),
      amountTolerance: money.inr(100),
      direction: 'debit',
    });
    expect(ruleMatches(rent, out('NEFT rent april', 25_000))).toBe(true);
    expect(ruleMatches(rent, out('NEFT rent april', 25_100))).toBe(true);
    expect(ruleMatches(rent, out('NEFT rent april', 24_899.99))).toBe(false);
    expect(ruleMatches(rent, out('NEFT salary', 25_000))).toBe(false);
    const refund = {
      narration: 'NEFT rent refund',
      debit: money.zero(),
      credit: money.inr(25_000),
    };
    expect(ruleMatches(rent, refund)).toBe(false);
    expect(ruleMatches({ ...rent, direction: 'credit' }, refund)).toBe(true);
    const usd = { narration: 'rent', debit: Money.of(2_500_000, 'USD'), credit: Money.zero('USD') };
    expect(ruleMatches(rent, usd)).toBe(false);
    expect(lineDirection(refund)).toBe('credit');
    expect(lineAmount(refund).equals(money.inr(25_000))).toBe(true);
  });

  it('precedence: specific bank account, then priority, then creation order', () => {
    const generic = rule({ pattern: 'swiggy', priority: 10 });
    const specific = rule({ pattern: 'swiggy', priority: 50, bankAccountId: bankA });
    const otherBank = rule({ pattern: 'swiggy', priority: 1, bankAccountId: bankB });
    const inactive = rule({ pattern: 'swiggy', priority: 0, isActive: false });
    const earlier = rule({ pattern: 'swig', priority: 10 });
    const line = { bankAccountId: bankA, ...out('UPI/Swiggy/9981', 250) };
    expect(applyReconciliationRules([generic, specific, otherBank, inactive], line)?.id).toBe(
      specific.id,
    );
    expect(applyReconciliationRules([generic, otherBank, inactive], line)?.id).toBe(generic.id);
    expect(applyReconciliationRules([generic, earlier], line)?.id).toBe(generic.id);
    expect(applyReconciliationRules([earlier, generic], line)?.id).toBe(earlier.id);
    // A more specific rule that fails its amount window falls through to the next candidate.
    const narrow = rule({ pattern: 'swiggy', bankAccountId: bankA, amount: money.inr(999) });
    expect(applyReconciliationRules([generic, narrow], line)?.id).toBe(generic.id);
    expect(applyReconciliationRules([rule({ pattern: 'zomato' })], line)).toBeNull();
    expect(applyReconciliationRules([], line)).toBeNull();
  });
});
