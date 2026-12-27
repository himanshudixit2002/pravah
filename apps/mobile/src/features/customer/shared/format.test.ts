import {
  calendarDateIn,
  discountPercent,
  formatCalendarDate,
  formatDistance,
  formatMoney,
  formatRating,
  formatTimeOfDay,
} from './format';

describe('format', () => {
  it('formats money with Indian grouping through the kernel', () => {
    expect(formatMoney({ amount: '10000000', currency: 'INR' }, 'en-IN')).toBe('₹1,00,000.00');
  });

  it('formats calendar dates without shifting them across zones', () => {
    expect(formatCalendarDate('2026-10-20', 'en-IN')).toMatch(/20 Oct 2026/);
    expect(formatCalendarDate('not a date', 'en-IN')).toBe('not a date');
  });

  it('reads an instant as a calendar date in the business zone', () => {
    expect(calendarDateIn('2026-10-25T20:00:00Z', 'Asia/Kolkata')).toBe('2026-10-26');
    expect(calendarDateIn('2026-10-25T20:00:00Z', 'UTC')).toBe('2026-10-25');
    expect(calendarDateIn('garbage', 'UTC')).toBeNull();
  });

  it('formats wall-clock times and distances', () => {
    expect(formatTimeOfDay('09:30', 'en-IN').toLowerCase()).toMatch(/9:30\s?am/);
    expect(formatTimeOfDay('9:30', 'en-IN')).toBe('9:30');
    expect(formatDistance(0.348, { km: 'km', m: 'm' })).toBe('350 m');
    expect(formatDistance(3.24, { km: 'km', m: 'm' })).toBe('3.2 km');
    expect(formatDistance(12.6, { km: 'km', m: 'm' })).toBe('13 km');
  });

  it('rounds ratings to one decimal and computes discounts in exact integers', () => {
    expect(formatRating(4.26)).toBe('4.3');
    expect(formatRating(5)).toBe('5.0');
    const inr = (amount: string) => ({ amount, currency: 'INR' as const });
    expect(discountPercent(inr('7500'), inr('10000'))).toBe(25);
    expect(discountPercent(inr('9999'), inr('10000'))).toBeNull();
    expect(discountPercent(inr('10000'), null)).toBeNull();
    expect(discountPercent(inr('12000'), inr('10000'))).toBeNull();
  });
});
