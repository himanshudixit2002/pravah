import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETENTION_POLICY,
  MIN_FINANCIAL_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
  createRetentionPolicy,
  isExpired,
  retainUntil,
  retentionDaysFor,
} from './retention';

describe('createRetentionPolicy', () => {
  it('defaults to 3 years / 7 years and accepts longer periods', () => {
    expect(createRetentionPolicy()).toEqual({ ok: true, value: DEFAULT_RETENTION_POLICY });
    expect(createRetentionPolicy({ defaultDays: 4000, financialDays: 4000 })).toEqual({
      ok: true,
      value: { defaultDays: 4000, financialDays: 4000 },
    });
  });

  it('rejects anything below the floors or non-integers', () => {
    const tooShort = createRetentionPolicy({ defaultDays: MIN_RETENTION_DAYS - 1 });
    expect(!tooShort.ok && tooShort.error.code).toBe('AUDIT_RETENTION_BELOW_MINIMUM');
    const financial = createRetentionPolicy({ financialDays: MIN_FINANCIAL_RETENTION_DAYS - 1 });
    expect(!financial.ok && financial.error.details.field).toBe('financialDays');
    expect(createRetentionPolicy({ defaultDays: 400.5 }).ok).toBe(false);
  });
});

describe('retention arithmetic', () => {
  const occurredAt = new Date('2020-01-01T00:00:00.000Z');

  it('picks the financial period by action prefix', () => {
    expect(retentionDaysFor(DEFAULT_RETENTION_POLICY, 'invoice.voided')).toBe(2555);
    expect(retentionDaysFor(DEFAULT_RETENTION_POLICY, 'product.updated')).toBe(1095);
  });

  it('computes retainUntil and expiry', () => {
    const until = retainUntil(DEFAULT_RETENTION_POLICY, { action: 'product.updated', occurredAt });
    expect(until.toISOString()).toBe('2022-12-31T00:00:00.000Z');
    expect(
      isExpired(
        DEFAULT_RETENTION_POLICY,
        { action: 'product.updated', occurredAt },
        new Date('2022-12-31T00:00:00.000Z'),
      ),
    ).toBe(false);
    expect(
      isExpired(
        DEFAULT_RETENTION_POLICY,
        { action: 'product.updated', occurredAt },
        new Date('2022-12-31T00:00:00.001Z'),
      ),
    ).toBe(true);
    expect(
      isExpired(
        DEFAULT_RETENTION_POLICY,
        { action: 'invoice.voided', occurredAt },
        new Date('2026-01-01T00:00:00Z'),
      ),
    ).toBe(false);
    expect(
      isExpired(
        DEFAULT_RETENTION_POLICY,
        { action: 'invoice.voided', occurredAt },
        new Date('2027-02-01T00:00:00Z'),
      ),
    ).toBe(true);
  });
});
