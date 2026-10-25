import { Money, SequentialIdGenerator } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type Account } from './account';
import { AccountMapping } from './account-mapping';
import { accountFromRecord, chartTemplate, instantiateTemplate } from './chart-templates';
import { closingEntries } from './fiscal-close';
import { buildOpeningBalanceLines } from './opening-balance';
import { validateJournalLines } from './journal-line';
import { type AccountBalanceRow } from './reports/types';

function chart(): Account[] {
  const template = chartTemplate('retail');
  if (!template.ok) throw new Error('template');
  const ids = new SequentialIdGenerator();
  return instantiateTemplate(template.value, WELL_KNOWN.organizationA, () => ids.next()).map((r) =>
    accountFromRecord(r, new Date('2026-04-01T00:00:00Z')),
  );
}

const byKey = (accounts: Account[], key: string) => {
  const found = accounts.find((a) => a.systemKey === key);
  if (!found) throw new Error(key);
  return found;
};

function row(
  accountId: Account['id'],
  debit: number,
  credit: number,
  openingDebit = 0,
  openingCredit = 0,
): AccountBalanceRow {
  return {
    accountId,
    openingDebit: money.inr(openingDebit),
    openingCredit: money.inr(openingCredit),
    debit: money.inr(debit),
    credit: money.inr(credit),
  };
}

describe('fiscal year close', () => {
  it('nets income and expenses into retained earnings', () => {
    const accounts = chart();
    const mapping = AccountMapping.fromAccounts(accounts);
    const sales = byKey(accounts, 'sales');
    const cogs = byKey(accounts, 'cogs');
    const rent = byKey(accounts, 'expense_rent');
    const ar = byKey(accounts, 'ar');
    const retained = byKey(accounts, 'retained_earnings');
    const result = closingEntries(
      accounts,
      [
        row(sales.id, 500, 10_500),
        row(cogs.id, 4_000, 0),
        row(rent.id, 1_000, 0, 200, 0),
        row(ar.id, 10_500, 0),
      ],
      mapping,
      'INR',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.netProfit.equals(money.inr(4_800))).toBe(true);
    const lines = validateJournalLines(result.value.lines, 'INR');
    expect(lines.ok).toBe(true);
    if (!lines.ok) return;
    expect(lines.value.map((l) => [l.accountId, l.debit.amount, l.credit.amount])).toEqual([
      [sales.id, 1_000_000n, 0n],
      [cogs.id, 0n, 400_000n],
      [rent.id, 0n, 120_000n],
      [retained.id, 0n, 480_000n],
    ]);
  });

  it('a loss debits retained earnings and nothing to close yields no lines', () => {
    const accounts = chart();
    const mapping = AccountMapping.fromAccounts(accounts);
    const rent = byKey(accounts, 'expense_rent');
    const retained = byKey(accounts, 'retained_earnings');
    const loss = closingEntries(accounts, [row(rent.id, 700, 0)], mapping, 'INR');
    expect(loss.ok && loss.value.netProfit.equals(money.inr(-700))).toBe(true);
    expect(loss.ok && loss.value.lines.at(-1)).toMatchObject({
      accountId: retained.id,
      debit: money.inr(700),
    });
    const nothing = closingEntries(accounts, [row(rent.id, 0, 0)], mapping, 'INR');
    expect(nothing.ok && nothing.value.lines).toEqual([]);
    const noRetained = closingEntries(
      accounts.filter((a) => a.systemKey !== 'retained_earnings'),
      [],
      AccountMapping.fromAccounts(accounts.filter((a) => a.systemKey !== 'retained_earnings')),
      'INR',
    );
    expect(!noRetained.ok && noRetained.error.code).toBe('ACCT_MAPPING_MISSING');
  });
});

describe('opening balance import', () => {
  it('balances the import against opening balance equity', () => {
    const accounts = chart();
    const mapping = AccountMapping.fromAccounts(accounts);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const bank = byKey(accounts, 'bank');
    const loan = accounts.find((a) => a.code === '2300');
    const equity = byKey(accounts, 'opening_balance_equity');
    if (!loan) throw new Error('loan');
    const lines = buildOpeningBalanceLines(
      [
        { accountId: bank.id, debit: money.inr(50_000), credit: null },
        { accountId: loan.id, debit: null, credit: money.inr(20_000) },
        { accountId: byKey(accounts, 'inventory').id, debit: money.zero(), credit: money.zero() },
      ],
      byId,
      mapping,
      'INR',
    );
    expect(lines.ok).toBe(true);
    if (!lines.ok) return;
    expect(lines.value).toEqual([
      { accountId: bank.id, debit: money.inr(50_000), credit: null },
      { accountId: loan.id, debit: null, credit: money.inr(20_000) },
      { accountId: equity.id, debit: null, credit: money.inr(30_000) },
    ]);
    const reversed = buildOpeningBalanceLines(
      [{ accountId: loan.id, debit: null, credit: money.inr(5) }],
      byId,
      mapping,
      'INR',
    );
    expect(reversed.ok && reversed.value.at(-1)).toEqual({
      accountId: equity.id,
      debit: money.inr(5),
      credit: null,
    });
  });

  it('rejects unknown, inactive, duplicate, equity and two-sided entries', () => {
    const accounts = chart();
    const mapping = AccountMapping.fromAccounts(accounts);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const bank = byKey(accounts, 'bank');
    const reason = (entries: Parameters<typeof buildOpeningBalanceLines>[0], map = byId) => {
      const r = buildOpeningBalanceLines(entries, map, mapping, 'INR');
      return r.ok ? 'ok' : r.error.details;
    };
    expect(
      reason([{ accountId: 'nope' as Account['id'], debit: money.inr(1), credit: null }]),
    ).toMatchObject({ accountId: 'nope' });
    expect(
      reason([
        { accountId: bank.id, debit: money.inr(1), credit: null },
        { accountId: bank.id, debit: money.inr(1), credit: null },
      ]),
    ).toMatchObject({ reason: 'duplicate' });
    expect(
      reason([
        {
          accountId: byKey(accounts, 'opening_balance_equity').id,
          debit: money.inr(1),
          credit: null,
        },
      ]),
    ).toMatchObject({ reason: 'equity' });
    expect(
      reason([{ accountId: bank.id, debit: money.inr(1), credit: money.inr(1) }]),
    ).toMatchObject({ reason: 'sides' });
    expect(reason([{ accountId: bank.id, debit: money.inr(-1), credit: null }])).toMatchObject({
      reason: 'sides',
    });
    expect(reason([])).toMatchObject({ reason: 'empty' });
    const inactive = new Map(byId);
    inactive.set(bank.id, { ...bank, isActive: false });
    expect(
      reason([{ accountId: bank.id, debit: money.inr(1), credit: null }], inactive),
    ).toMatchObject({ accountId: bank.id });
    expect(Money.zero('INR').isZero()).toBe(true);
  });
});
