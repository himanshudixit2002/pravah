import { describe, expect, it } from 'vitest';
import {
  AccountingErrors,
  MODULE_NAME,
  createAccountingTestKit,
  createInMemoryAccounting,
  defaultPostingRules,
} from './index';

describe('accounting module', () => {
  it('exposes its name, errors and the factories', async () => {
    expect(MODULE_NAME).toBe('accounting');
    expect(AccountingErrors.JournalUnbalanced.code).toBe('ACCT_JOURNAL_UNBALANCED');
    const plain = createInMemoryAccounting();
    expect(Object.keys(plain.module.useCases)).toHaveLength(26);
    expect(Object.keys(plain.module.queries)).toHaveLength(30);
    expect(plain.module.handlers).toHaveLength(defaultPostingRules().eventNames().length + 2);
    const kit = createAccountingTestKit();
    const accounts = await kit.seedChart('services');
    expect(accounts.some((a) => a.name === 'Service Revenue')).toBe(true);
    expect(kit.mapping().missingKeys()).toEqual([]);
  });
});
