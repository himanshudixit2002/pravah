import { describe, expect, it } from 'vitest';
import { DOCUMENT_DATE_FORMATS, formatDateExample } from './date-format-example';

const DATE = new Date('2026-10-26T20:00:00Z');
const IST = { timeZone: 'Asia/Kolkata', locale: 'en-IN' };

describe('formatDateExample', () => {
  it('renders every accepted pattern in the organization time zone', () => {
    // 20:00 UTC on the 26th is already the 27th in India.
    expect(DOCUMENT_DATE_FORMATS.map((pattern) => formatDateExample(pattern, DATE, IST))).toEqual([
      '27/10/2026',
      '27-10-2026',
      '2026-10-27',
      '10/27/2026',
      '27 Oct 2026',
    ]);
  });

  it('names the month in the requested language', () => {
    const hindi = formatDateExample('dd MMM yyyy', DATE, { ...IST, locale: 'hi-IN' });
    expect(hindi.startsWith('27 ')).toBe(true);
    expect(hindi).toMatch(/[ऀ-ॿ]/);
  });
});
