import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCOUNTING_SETTINGS, validatePolicy, withPolicy } from './settings';

describe('accounting policy', () => {
  it('accepts a point value in the ledger currency up to ₹1,000 and refuses the rest', () => {
    const ok = validatePolicy(
      { requireJournalApproval: true, loyaltyPointValue: Money.of(25, 'INR') },
      'inr',
    );
    expect(ok.ok).toBe(true);
    const code = (value: Money) => {
      const r = validatePolicy({ requireJournalApproval: false, loyaltyPointValue: value }, 'INR');
      return r.ok ? 'ok' : r.error.code;
    };
    expect(code(Money.of(-1, 'INR'))).toBe('ACCT_SETTINGS_INVALID');
    expect(code(Money.of(100_001, 'INR'))).toBe('ACCT_SETTINGS_INVALID');
    expect(code(Money.of(100_000, 'INR'))).toBe('ok');
    expect(code(Money.of(5, 'USD'))).toBe('ACCT_CURRENCY_MISMATCH');
  });

  it('applies a stored policy onto the organisation settings with its version', () => {
    expect(DEFAULT_ACCOUNTING_SETTINGS).toMatchObject({
      requireJournalApproval: false,
      policyVersion: 0,
    });
    const applied = withPolicy(
      DEFAULT_ACCOUNTING_SETTINGS,
      { requireJournalApproval: true, loyaltyPointValue: Money.of(50, 'INR') },
      4,
    );
    expect(applied).toMatchObject({
      requireJournalApproval: true,
      policyVersion: 4,
      fiscalYearStartMonth: 4,
    });
    expect(applied.loyaltyPointValue.amount).toBe(50n);
  });
});
