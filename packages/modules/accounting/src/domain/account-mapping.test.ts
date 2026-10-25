import { SequentialIdGenerator } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type Account } from './account';
import { AccountMapping } from './account-mapping';
import { accountFromRecord, chartTemplate, instantiateTemplate } from './chart-templates';

function retailAccounts(): Account[] {
  const template = chartTemplate('retail');
  if (!template.ok) throw new Error('template');
  const ids = new SequentialIdGenerator();
  return instantiateTemplate(template.value, WELL_KNOWN.organizationA, () => ids.next()).map((r) =>
    accountFromRecord(r, new Date('2026-04-01T00:00:00Z')),
  );
}

describe('AccountMapping', () => {
  it('resolves system keys, tax outputs and expense categories', () => {
    const accounts = retailAccounts();
    const mapping = AccountMapping.fromAccounts(accounts);
    const ar = accounts.find((a) => a.systemKey === 'ar');
    expect(mapping.get('ar')).toBe(ar?.id);
    expect(mapping.account(ar?.id ?? ('x' as Account['id']))?.code).toBe('1200');
    expect(mapping.require('ar').ok).toBe(true);
    const missing = mapping.require('fx_gain_unrealized');
    expect(missing.ok).toBe(true);
    expect(mapping.taxOutput('CGST').ok).toBe(true);
    expect(mapping.taxOutput('SGST').ok).toBe(true);
    expect(mapping.taxOutput('IGST').ok).toBe(true);
    expect(mapping.taxOutput('CESS').ok).toBe(true);
    expect(mapping.taxOutput('VAT').ok).toBe(true);
    const none = mapping.taxOutput('NONE');
    expect(!none.ok && none.error.code).toBe('ACCT_MAPPING_MISSING');
    const rent = accounts.find((a) => a.systemKey === 'expense_rent');
    expect(mapping.expenseFor('Rent')).toEqual({ ok: true, value: rent?.id });
    expect(mapping.expenseFor('rent & utilities')).toEqual({
      ok: true,
      value: mapping.get('general_expense'),
    });
    expect(mapping.expenseFor(null)).toEqual({ ok: true, value: mapping.get('general_expense') });
  });

  it('ignores inactive accounts and reports missing keys', () => {
    const accounts = retailAccounts().map((a) =>
      a.systemKey === 'ar' ? { ...a, isActive: false } : a,
    );
    const mapping = AccountMapping.fromAccounts(accounts);
    expect(mapping.get('ar')).toBeNull();
    expect(mapping.missingKeys()).toEqual(['ar']);
    const r = mapping.require('ar');
    expect(!r.ok && r.error.details).toEqual({ key: 'ar' });
  });
});
