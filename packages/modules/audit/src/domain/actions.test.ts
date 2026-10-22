import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTIONS,
  FINANCIAL_ACTION_PREFIXES,
  isFinancialAction,
  parseAction,
  parseSubjectId,
  parseSubjectType,
} from './actions';

describe('parseAction', () => {
  it('accepts dotted lowercase identifiers and trims', () => {
    expect(parseAction(' invoice.voided ')).toEqual({ ok: true, value: 'invoice.voided' });
    expect(parseAction('platform.impersonation.started').ok).toBe(true);
    expect(parseAction('credit_note.issued_v2').ok).toBe(true);
  });

  it('rejects anything else', () => {
    for (const bad of [
      '',
      'invoice',
      'Invoice.Voided',
      'invoice..voided',
      '.a',
      'a.',
      'a b.c',
      'a'.repeat(201) + '.b',
    ]) {
      const result = parseAction(bad);
      expect(result.ok, bad).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('AUDIT_INVALID_ACTION');
    }
  });
});

describe('parseSubjectType / parseSubjectId', () => {
  it('validates subject types', () => {
    expect(parseSubjectType('invoice').ok).toBe(true);
    expect(parseSubjectType('organization_member').ok).toBe(true);
    expect(parseSubjectType('Invoice').ok).toBe(false);
    expect(parseSubjectType('a.b').ok).toBe(false);
    expect(parseSubjectType('').ok).toBe(false);
  });

  it('validates subject ids', () => {
    expect(parseSubjectId(' 42 ')).toEqual({ ok: true, value: '42' });
    expect(parseSubjectId('   ').ok).toBe(false);
    expect(parseSubjectId('x'.repeat(201)).ok).toBe(false);
  });
});

describe('isFinancialAction', () => {
  it('classifies by prefix', () => {
    expect(isFinancialAction('invoice.voided')).toBe(true);
    expect(isFinancialAction('subscription.changed')).toBe(true);
    expect(isFinancialAction('accounting_period.locked')).toBe(true);
    expect(isFinancialAction('product.updated')).toBe(false);
    expect(isFinancialAction('invoices.listed')).toBe(false);
    expect(isFinancialAction(AUDIT_ACTIONS.exported)).toBe(false);
    for (const prefix of FINANCIAL_ACTION_PREFIXES)
      expect(isFinancialAction(`${prefix}x`)).toBe(true);
  });

  it('keeps reward claims, draws and prizes for the financial period (they decide who gets value)', () => {
    // three of the sensitive events the audit handlers record
    expect(isFinancialAction('claim.approved')).toBe(true);
    expect(isFinancialAction('claim.rejected')).toBe(true);
    expect(isFinancialAction('draw.completed')).toBe(true);
    expect(isFinancialAction('prize.fulfilled')).toBe(true);
    expect(isFinancialAction('reward.granted')).toBe(true);
    // the other sensitive events stay on the default period unless their subject is financial
    expect(isFinancialAction('review.moderated')).toBe(false);
    expect(isFinancialAction('organization_member.removed')).toBe(false);
    expect(isFinancialAction('claims.listed')).toBe(false);
  });
});
