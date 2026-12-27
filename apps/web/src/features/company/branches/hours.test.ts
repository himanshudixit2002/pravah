import { type OpeningHours } from '@pravah/organizations';
import { describe, expect, it } from 'vitest';
import {
  addHoliday,
  addRange,
  copyToAllDays,
  hoursIssues,
  removeHoliday,
  removeRange,
  setDayOpen,
  updateRange,
  WEEK,
} from './hours';

const EMPTY: OpeningHours = { weekly: {}, holidays: [] };

describe('opening hours editing', () => {
  it('opens a day with default hours and closes it again', () => {
    const open = setDayOpen(EMPTY, 'mon', true);
    expect(open.weekly.mon).toEqual([{ open: '09:00', close: '21:00' }]);
    expect(setDayOpen(open, 'mon', true)).toBe(open);
    expect(setDayOpen(open, 'mon', false).weekly).toEqual({});
  });

  it('adds a later shift, edits and removes ranges', () => {
    const lunch = updateRange(setDayOpen(EMPTY, 'tue', true), 'tue', 0, { close: '14:00' });
    const split = addRange(lunch, 'tue');
    expect(split.weekly.tue).toEqual([
      { open: '09:00', close: '14:00' },
      { open: '15:00', close: '18:00' },
    ]);
    expect(removeRange(split, 'tue', 0).weekly.tue).toEqual([{ open: '15:00', close: '18:00' }]);
  });

  it('never exceeds four ranges and stays inside the day', () => {
    let hours = updateRange(setDayOpen(EMPTY, 'sat', true), 'sat', 0, { close: '22:00' });
    hours = addRange(hours, 'sat');
    expect(hours.weekly.sat?.[1]).toEqual({ open: '23:00', close: '23:59' });
    hours = addRange(addRange(hours, 'sat'), 'sat');
    expect(addRange(hours, 'sat').weekly.sat).toHaveLength(4);
  });

  it('copies one day to the whole week', () => {
    const hours = copyToAllDays(setDayOpen(EMPTY, 'wed', true), 'wed');
    expect(WEEK.every((day) => hours.weekly[day]?.[0]?.open === '09:00')).toBe(true);
  });

  it('keeps holidays unique, sorted and valid', () => {
    const hours = addHoliday(addHoliday(addHoliday(EMPTY, '2026-11-08'), '2026-01-26'), '2026-11-08');
    expect(hours.holidays).toEqual(['2026-01-26', '2026-11-08']);
    expect(addHoliday(hours, '2026-13-01')).toBe(hours);
    expect(removeHoliday(hours, '2026-01-26').holidays).toEqual(['2026-11-08']);
  });

  it('reports invalid, inverted and overlapping ranges by row', () => {
    const hours: OpeningHours = {
      weekly: {
        mon: [{ open: '9:00', close: '18:00' }],
        tue: [{ open: '18:00', close: '09:00' }],
        wed: [
          { open: '09:00', close: '14:00' },
          { open: '13:00', close: '18:00' },
        ],
        thu: [{ open: '09:00', close: '18:00' }],
      },
      holidays: [],
    };
    expect(hoursIssues(hours)).toEqual([
      { day: 'mon', index: 0, code: 'TIME_INVALID' },
      { day: 'tue', index: 0, code: 'TIME_RANGE_INVALID' },
      { day: 'wed', index: 1, code: 'TIME_RANGES_OVERLAP' },
    ]);
  });
});
