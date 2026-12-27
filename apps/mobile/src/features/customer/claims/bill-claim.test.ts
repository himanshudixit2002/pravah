import { Money } from '@pravah/kernel';
import { ORG_A } from '../testing/fixtures';
import { formatIndianDate, localIsoDate, parseIndianDate, validateBillClaim } from './bill-claim';

const TODAY = '2026-10-26';
const valid = {
  organizationId: ORG_A,
  invoiceNumber: ' inv-1024 ',
  amount: Money.of(125000, 'INR'),
  date: '20/10/2026',
};

describe('parseIndianDate', () => {
  it('reads day-first dates with / - or . separators', () => {
    expect(parseIndianDate('20/10/2026')).toBe('2026-10-20');
    expect(parseIndianDate('5-1-2026')).toBe('2026-01-05');
    expect(parseIndianDate(' 29.02.2028 ')).toBe('2028-02-29');
  });

  it('refuses impossible or ambiguous dates', () => {
    expect(parseIndianDate('31/02/2026')).toBeNull();
    expect(parseIndianDate('2026-10-20')).toBeNull();
    expect(parseIndianDate('20/13/2026')).toBeNull();
    expect(parseIndianDate('')).toBeNull();
  });

  it('round-trips with formatIndianDate', () => {
    expect(formatIndianDate('2026-01-05')).toBe('05/01/2026');
    expect(parseIndianDate(formatIndianDate('2026-12-31'))).toBe('2026-12-31');
  });
});

describe('validateBillClaim', () => {
  it('cleans a valid claim (trimmed number, ISO date)', () => {
    const result = validateBillClaim(valid, TODAY);
    expect(result).toEqual({
      ok: true,
      value: {
        organizationId: ORG_A,
        invoiceNumber: 'inv-1024',
        amount: valid.amount,
        invoiceDate: '2026-10-20',
      },
    });
  });

  it('reports every missing field at once', () => {
    expect(
      validateBillClaim({ organizationId: null, invoiceNumber: ' ', amount: null, date: '' }, TODAY),
    ).toEqual({
      ok: false,
      errors: { business: 'required', invoiceNumber: 'required', amount: 'required', date: 'required' },
    });
  });

  it('refuses zero amounts, odd invoice numbers, future and year-old dates', () => {
    const check = (patch: Partial<typeof valid>) => validateBillClaim({ ...valid, ...patch }, TODAY);
    expect(check({ amount: Money.zero('INR') })).toMatchObject({ errors: { amount: 'invalid' } });
    expect(check({ invoiceNumber: '#INV?' })).toMatchObject({ errors: { invoiceNumber: 'invalid' } });
    expect(check({ date: '27/10/2026' })).toMatchObject({ errors: { date: 'future' } });
    expect(check({ date: '25/10/2025' })).toMatchObject({ errors: { date: 'tooOld' } });
    expect(check({ date: '26/10/2025' }).ok).toBe(true);
    expect(check({ date: '30/02/2026' })).toMatchObject({ errors: { date: 'invalid' } });
  });
});

describe('localIsoDate', () => {
  it('formats the local calendar date', () => {
    const date = new Date(2026, 0, 5, 12, 0, 0);
    expect(localIsoDate(date.getTime())).toBe('2026-01-05');
  });
});
