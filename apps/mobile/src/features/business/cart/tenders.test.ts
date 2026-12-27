import { Money } from '@pravah/kernel';
import { inr } from './test-fixtures';
import { changeFor, planTenders, remainingDue, type Tender } from './tenders';

function tender(id: string, overrides: Partial<Tender>): Tender {
  return { id, method: 'upi', amount: inr('0'), tendered: null, reference: null, ...overrides };
}

const none = Money.zero('INR');

describe('planTenders', () => {
  it('gives change when the cash handed over exceeds the cash share', () => {
    const plan = planTenders({
      grandTotal: inr('236'),
      tenders: [tender('t1', { method: 'cash', amount: inr('236'), tendered: inr('500') })],
      voucherTotal: none,
      hasCustomer: false,
    });

    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.value.change).toEqual(inr('264'));
      expect(plan.value.settled).toEqual(inr('236'));
      expect(plan.value.outstanding).toEqual(inr('0'));
    }
  });

  it('settles a bill split across cash and UPI', () => {
    const plan = planTenders({
      grandTotal: inr('236'),
      tenders: [
        tender('t1', { method: 'cash', amount: inr('100'), tendered: inr('100') }),
        tender('t2', { method: 'upi', amount: inr('136'), reference: '4122 9981' }),
      ],
      voucherTotal: none,
      hasCustomer: false,
    });

    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.value.settled).toEqual(inr('236'));
      expect(plan.value.change).toEqual(inr('0'));
    }
  });

  it('counts vouchers accepted as payment towards the bill', () => {
    const plan = planTenders({
      grandTotal: inr('590'),
      tenders: [tender('t1', { method: 'card', amount: inr('490') })],
      voucherTotal: inr('100'),
      hasCustomer: false,
    });

    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.value.outstanding).toEqual(inr('0'));
  });

  it('refuses payments that add up to more than the bill', () => {
    const plan = planTenders({
      grandTotal: inr('236'),
      tenders: [
        tender('t1', { method: 'card', amount: inr('200') }),
        tender('t2', { method: 'upi', amount: inr('37') }),
      ],
      voucherTotal: none,
      hasCustomer: true,
    });

    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error.code).toBe('BUSINESS_TENDER_EXCEEDS_BILL');
  });

  it('leaves a remainder unpaid only for a named customer', () => {
    const input = {
      grandTotal: inr('236'),
      tenders: [tender('t1', { method: 'upi', amount: inr('200') })],
      voucherTotal: none,
    };

    const walkIn = planTenders({ ...input, hasCustomer: false });
    const known = planTenders({ ...input, hasCustomer: true });

    expect(walkIn.ok).toBe(false);
    if (!walkIn.ok) expect(walkIn.error.code).toBe('BUSINESS_TENDER_CREDIT_NEEDS_CUSTOMER');
    expect(known.ok).toBe(true);
    if (known.ok) expect(known.value.outstanding).toEqual(inr('36'));
  });

  it('refuses cash received below the cash share', () => {
    const plan = planTenders({
      grandTotal: inr('236'),
      tenders: [tender('t1', { method: 'cash', amount: inr('236'), tendered: inr('200') })],
      voucherTotal: none,
      hasCustomer: false,
    });

    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error.code).toBe('BUSINESS_TENDER_CASH_SHORT');
  });

  it('refuses a tendered amount on a non-cash payment and zero amounts', () => {
    const upiWithNote = planTenders({
      grandTotal: inr('100'),
      tenders: [tender('t1', { method: 'upi', amount: inr('100'), tendered: inr('100') })],
      voucherTotal: none,
      hasCustomer: false,
    });
    const zero = planTenders({
      grandTotal: inr('100'),
      tenders: [tender('t1', { method: 'card', amount: inr('0') })],
      voucherTotal: none,
      hasCustomer: true,
    });

    expect(upiWithNote.ok).toBe(false);
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error.code).toBe('BUSINESS_TENDER_INVALID');
  });

  it('allows at most ten payments on one bill', () => {
    const tenders = Array.from({ length: 11 }, (_, index) =>
      tender(`t${index}`, { method: 'upi', amount: inr('1') }),
    );

    const plan = planTenders({
      grandTotal: inr('100'),
      tenders,
      voucherTotal: none,
      hasCustomer: true,
    });

    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error.code).toBe('BUSINESS_TENDER_TOO_MANY');
  });
});

describe('remainingDue and changeFor', () => {
  it('shows what is still to collect and never goes below zero', () => {
    const paid = [tender('t1', { method: 'upi', amount: inr('100') })];

    expect(remainingDue(inr('236'), paid, none)).toEqual(inr('136'));
    expect(remainingDue(inr('236'), paid, inr('136'))).toEqual(inr('0'));
    expect(remainingDue(inr('50'), paid, none)).toEqual(inr('0'));
  });

  it('computes change only once the note covers the cash share', () => {
    expect(changeFor(inr('236'), inr('500'))).toEqual(inr('264'));
    expect(changeFor(inr('236'), inr('200'))).toBeNull();
    expect(changeFor(inr('236'), null)).toBeNull();
  });
});
