import { describe, expect, it } from 'vitest';
import { fiscalYearLabel, previewDocumentNumber } from './series-preview';

describe('fiscalYearLabel', () => {
  it('labels an April-start year with both calendar years', () => {
    expect(fiscalYearLabel(new Date('2026-10-26T06:00:00Z'), 4, 'Asia/Kolkata')).toBe('2026-27');
    expect(fiscalYearLabel(new Date('2027-03-31T12:00:00Z'), 4, 'Asia/Kolkata')).toBe('2026-27');
  });

  it('switches years at the start month in the organization time zone', () => {
    // 31 March 19:00 UTC is already 1 April 00:30 in India: the new fiscal year.
    expect(fiscalYearLabel(new Date('2027-03-31T19:00:00Z'), 4, 'Asia/Kolkata')).toBe('2027-28');
    expect(fiscalYearLabel(new Date('2027-03-31T19:00:00Z'), 4, 'UTC')).toBe('2026-27');
  });

  it('uses the plain year for a calendar fiscal year and wraps the century', () => {
    expect(fiscalYearLabel(new Date('2026-06-01T00:00:00Z'), 1, 'Asia/Kolkata')).toBe('2026');
    expect(fiscalYearLabel(new Date('2099-12-01T00:00:00Z'), 4, 'Asia/Kolkata')).toBe('2099-00');
  });
});

describe('previewDocumentNumber', () => {
  it('formats prefix, fiscal year and the padded number like the numbering service', () => {
    expect(previewDocumentNumber({ prefix: 'INV', padding: 4 }, '2026-27')).toBe('INV/2026-27/0001');
    expect(previewDocumentNumber({ prefix: ' bill ', padding: 6 }, '2026-27', 42)).toBe(
      'BILL/2026-27/000042',
    );
  });

  it('keeps the padding inside the allowed 1-8 range while the user types', () => {
    expect(previewDocumentNumber({ prefix: 'A', padding: 0 }, '2026')).toBe('A/2026/1');
    expect(previewDocumentNumber({ prefix: 'A', padding: 12 }, '2026')).toBe('A/2026/00000001');
  });
});
