import { describe, expect, it } from 'vitest';
import { isoDate } from './dates';
import { fiscalYearBounds, fiscalYearBoundsAround, nextFiscalYearBounds } from './period';

describe('fiscal year bounds around existing years', () => {
  const april = fiscalYearBounds(isoDate('2026-06-10'), 4);

  it('is the calendar year when nothing is in the way', () => {
    expect(fiscalYearBoundsAround(isoDate('2027-06-10'), 4, [april])).toEqual({
      label: '2027-28',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
    });
    expect(fiscalYearBoundsAround(isoDate('2027-06-10'), 1, [])).toEqual({
      label: '2027',
      startDate: '2027-01-01',
      endDate: '2027-12-31',
    });
  });

  it('starts a transition year the day after the last year when the start month changed', () => {
    // April-March books, then the organisation moves to calendar years.
    expect(fiscalYearBoundsAround(isoDate('2027-05-01'), 1, [april])).toEqual({
      label: '2027',
      startDate: '2027-04-01',
      endDate: '2027-12-31',
    });
    // A July start would reuse the label of the April year: the transition year gets a T suffix.
    expect(fiscalYearBoundsAround(isoDate('2027-05-01'), 7, [april])).toEqual({
      label: '2026-27T',
      startDate: '2027-04-01',
      endDate: '2027-06-30',
    });
  });

  it('ends before a later year that already exists', () => {
    const later = fiscalYearBounds(isoDate('2028-02-01'), 1);
    expect(fiscalYearBoundsAround(isoDate('2027-06-10'), 4, [later])).toEqual({
      label: '2027-28',
      startDate: '2027-04-01',
      endDate: '2027-12-31',
    });
    expect(nextFiscalYearBounds(april, 4)).toEqual({
      label: '2027-28',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
    });
  });
});
