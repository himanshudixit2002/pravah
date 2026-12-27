import { describe, expect, it } from 'vitest';
import { auditSearch, readAuditFilters, toAuditFilter, zonedDayStart } from './audit-filters';

describe('readAuditFilters', () => {
  it('keeps valid values and drops malformed ones', () => {
    expect(
      readAuditFilters({
        action: ' Invoice. ',
        subject: 'invoice',
        actor: 'robot',
        from: '2026-10-01',
        to: '2026-13-01',
        cursor: 'abc',
      }),
    ).toEqual({
      action: 'invoice.',
      subject: 'invoice',
      actor: '',
      from: '2026-10-01',
      to: '',
      cursor: 'abc',
    });
    expect(readAuditFilters({ action: 'drop table;' }).action).toBe('');
  });
});

describe('toAuditFilter', () => {
  it('treats a partial action as a prefix and a full one as exact', () => {
    const values = readAuditFilters({ action: 'invoice.' });
    expect(toAuditFilter(values, 'Asia/Kolkata')).toEqual({ actionPrefix: 'invoice.' });
    expect(toAuditFilter(readAuditFilters({ action: 'invoice.voided' }), 'Asia/Kolkata')).toEqual({
      action: 'invoice.voided',
    });
  });

  it('turns calendar days into instants in the organization time zone (to is exclusive)', () => {
    const filter = toAuditFilter(
      readAuditFilters({ from: '2026-10-01', to: '2026-10-31', actor: 'user', subject: 'member' }),
      'Asia/Kolkata',
    );
    expect(filter).toEqual({
      from: '2026-09-30T18:30:00.000Z',
      to: '2026-10-31T18:30:00.000Z',
      actorType: 'user',
      subjectType: 'member',
    });
  });
});

describe('zonedDayStart', () => {
  it('handles zones on both sides of UTC', () => {
    expect(zonedDayStart('2026-01-15', 'UTC')).toBe('2026-01-15T00:00:00.000Z');
    expect(zonedDayStart('2026-01-15', 'America/New_York')).toBe('2026-01-15T05:00:00.000Z');
  });
});

describe('auditSearch', () => {
  it('writes only the values that are set, in a stable order', () => {
    expect(auditSearch({ to: '2026-10-31', action: 'invoice.', actor: '', cursor: '' })).toBe(
      'action=invoice.&to=2026-10-31',
    );
  });
});
