import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_TYPES,
  isSystemAccountKey,
  normalBalanceFor,
  validateNewAccount,
  type NewAccount,
  type SystemAccountKey,
} from './account';

const base: NewAccount = {
  organizationId: WELL_KNOWN.organizationA,
  code: '1100',
  name: 'Bank Account',
  type: 'asset',
  groupKey: 'bank',
  isBank: true,
};

describe('account', () => {
  it('derives the normal balance from the type', () => {
    expect(ACCOUNT_TYPES.map(normalBalanceFor)).toEqual([
      'debit',
      'credit',
      'credit',
      'credit',
      'debit',
    ]);
  });

  it('recognises system keys including expense categories', () => {
    expect(isSystemAccountKey('ar')).toBe(true);
    expect(isSystemAccountKey('expense_rent')).toBe(true);
    expect(isSystemAccountKey('expense_')).toBe(false);
    expect(isSystemAccountKey('Expense_Rent')).toBe(false);
    expect(isSystemAccountKey(42)).toBe(false);
  });

  it('normalises and validates a new account', () => {
    const ok = validateNewAccount({ ...base, code: ' 1100 ', name: ' Bank ', currency: 'inr' });
    expect(ok.ok && ok.value).toMatchObject({
      code: '1100',
      name: 'Bank',
      currency: 'INR',
      normalBalance: 'debit',
      isSystem: false,
      systemKey: null,
      parentId: null,
    });
  });

  it('rejects bad codes, names, groups, keys, flags and currencies', () => {
    const bad = (patch: Partial<NewAccount>) => {
      const r = validateNewAccount({ ...base, ...patch });
      return r.ok ? 'ok' : r.error.code;
    };
    expect(bad({ code: '' })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ code: 'a'.repeat(21) })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ name: 'x' })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ type: 'thing' as NewAccount['type'] })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ groupKey: 'Bad Group' })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ systemKey: 'nope' as SystemAccountKey })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ type: 'income', isBank: true })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ isBank: true, isCash: true })).toBe('ACCT_INVALID_ACCOUNT');
    expect(bad({ currency: 'rupees' })).toBe('VALIDATION_FAILED');
    expect(bad({ isBank: false, isCash: true })).toBe('ok');
  });
});
