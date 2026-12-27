import { inr } from '../cart/test-fixtures';
import { cashCloseRows, countedAmounts, totalVariance } from './cash-close';

const expected = [
  { method: 'cash' as const, amount: { amount: '1250000', currency: 'INR' } },
  { method: 'upi' as const, amount: { amount: '845000', currency: 'INR' } },
];

describe('cash close', () => {
  it('lists every method, expecting zero where the session took none', () => {
    const rows = cashCloseRows(expected, {}, 'INR');

    expect(rows.map((row) => [row.method, row.expected])).toEqual([
      ['cash', inr('12500')],
      ['upi', inr('8450')],
      ['card', inr('0')],
    ]);
    expect(totalVariance(rows, 'INR')).toBeNull();
    expect(countedAmounts(rows)).toBeNull();
  });

  it('shows the shortfall per method and for the day', () => {
    const rows = cashCloseRows(
      expected,
      { cash: inr('12450'), upi: inr('8450'), card: inr('0') },
      'INR',
    );

    expect(rows[0]?.variance).toEqual(inr('-50'));
    expect(rows[1]?.variance).toEqual(inr('0'));
    expect(totalVariance(rows, 'INR')).toEqual(inr('-50'));
    expect(countedAmounts(rows)).toEqual([
      { method: 'cash', amount: { amount: '1245000', currency: 'INR' } },
      { method: 'upi', amount: { amount: '845000', currency: 'INR' } },
      { method: 'card', amount: { amount: '0', currency: 'INR' } },
    ]);
  });

  it('counts an excess as a positive difference', () => {
    const rows = cashCloseRows(
      expected,
      { cash: inr('12510'), upi: inr('8450'), card: inr('0') },
      'INR',
    );

    expect(totalVariance(rows, 'INR')).toEqual(inr('10'));
  });
});
