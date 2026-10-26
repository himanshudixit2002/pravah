import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { applyAccountPatch, isCustomSystemKey, type Account } from './account';

const NOW = new Date('2026-05-01T00:00:00Z');
const base: Account = {
  id: asId('00000000-0000-4000-8000-00000000a001'),
  organizationId: asId('00000000-0000-4000-8000-00000000000a'),
  code: '5110',
  name: 'Rent',
  type: 'expense',
  groupKey: 'operating_expenses',
  parentId: null,
  isSystem: true,
  systemKey: 'expense_rent',
  normalBalance: 'debit',
  isBank: false,
  isCash: false,
  currency: 'INR',
  isActive: true,
  version: 3,
  createdAt: NOW,
  updatedAt: NOW,
};

describe('account patches', () => {
  it('renames and regroups, keeping code, type, role and version', () => {
    const patched = applyAccountPatch(base, { name: '  Shop Rent ', groupKey: 'premises' }, NOW);
    expect(patched.ok && patched.value).toMatchObject({
      name: 'Shop Rent',
      groupKey: 'premises',
      code: '5110',
      type: 'expense',
      systemKey: 'expense_rent',
      version: 3,
    });
  });

  it('refuses bad names, groups and self-parenting, and never deactivates a system account', () => {
    const code = (patch: Parameters<typeof applyAccountPatch>[1], account: Account = base) => {
      const r = applyAccountPatch(account, patch, NOW);
      return r.ok ? 'ok' : r.error.code;
    };
    expect(code({ name: 'x' })).toBe('ACCT_INVALID_ACCOUNT');
    expect(code({ groupKey: 'Bad Group' })).toBe('ACCT_INVALID_ACCOUNT');
    expect(code({ parentId: base.id })).toBe('ACCT_INVALID_ACCOUNT');
    expect(code({ isActive: false })).toBe('ACCT_SYSTEM_ACCOUNT_PROTECTED');
    expect(code({ isActive: false }, { ...base, isSystem: false, systemKey: null })).toBe('ok');
  });

  it('lets custom accounts carry only a purchasing category role', () => {
    expect(isCustomSystemKey('expense_courier')).toBe(true);
    expect(isCustomSystemKey('ar')).toBe(false);
    expect(isCustomSystemKey('expense_')).toBe(false);
  });
});
