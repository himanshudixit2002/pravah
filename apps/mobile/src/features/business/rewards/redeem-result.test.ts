import { CommonErrors, DomainError } from '@pravah/kernel';
import { DomainFailure } from '@/lib/errors';
import { CODE_REJECTIONS, type CodeCheckDto } from '../data/gateways/rewards';
import { viewOfCheck, viewOfFailure, viewOfRedeem } from './redeem-result';

const quote = {
  code: 'GOLD7XK2',
  kind: 'voucher' as const,
  amount: { amount: '10000', currency: 'INR' },
  treatment: 'promotional_expense' as const,
  campaignName: 'Festive gold',
  reservationId: null,
  giftName: null,
  customerName: 'Rahul S.',
  expiresAt: null,
};

describe('redeem result mapping', () => {
  it('accepts a valid code with the success haptic', () => {
    const view = viewOfCheck({ valid: true, quote }, 'en-IN');

    expect(view).toMatchObject({
      status: 'accepted',
      tone: 'success',
      haptic: 'scanAccepted',
      reasonKey: null,
    });
  });

  it('gives every rewards reason its own message', () => {
    const keys = CODE_REJECTIONS.map(
      (reason) =>
        viewOfCheck({ valid: false, reason, minimumSpend: null } satisfies CodeCheckDto, 'en-IN')
          .reasonKey,
    );

    expect(new Set(keys).size).toBe(CODE_REJECTIONS.length);
    expect(keys).not.toContain(null);
  });

  it('marks unknown and already-used codes as danger and the rest as warnings', () => {
    const tone = (reason: (typeof CODE_REJECTIONS)[number]) =>
      viewOfCheck({ valid: false, reason, minimumSpend: null }, 'en-IN').tone;

    expect(tone('CODE_NOT_FOUND')).toBe('danger');
    expect(tone('ALREADY_REDEEMED')).toBe('danger');
    expect(tone('EXPIRED')).toBe('warning');
    expect(tone('DAILY_LIMIT_REACHED')).toBe('warning');
  });

  it('tells the cashier the minimum spend in Indian format', () => {
    const view = viewOfCheck(
      {
        valid: false,
        reason: 'MIN_SPEND_NOT_MET',
        minimumSpend: { amount: '15000000', currency: 'INR' },
      },
      'en-IN',
    );

    expect(view.reasonKey).toBe('minSpend');
    expect(view.params).toEqual({ amount: '₹1,50,000.00' });
    expect(view.haptic).toBe('scanRejected');
    expect(view.retryable).toBe(false);
  });

  it('maps a redemption the same way as a check', () => {
    expect(viewOfRedeem({ redeemed: false, reason: 'EXPIRED' }).reasonKey).toBe('expired');
    expect(
      viewOfRedeem({
        redeemed: true,
        redemption: {
          voucherId: 'v1',
          code: 'GOLD7XK2',
          value: quote.amount,
          campaignName: null,
          giftName: null,
          redeemedAt: '2026-10-26T10:00:00.000Z',
        },
      }).status,
    ).toBe('accepted');
  });

  it('reads a reason raised by the redemption function like a refusal', () => {
    const raced = new DomainFailure(
      new DomainError({ code: 'ALREADY_REDEEMED', message: 'Voucher already redeemed' }),
    );

    expect(viewOfFailure(raced)).toMatchObject({
      status: 'rejected',
      reasonKey: 'alreadyRedeemed',
      tone: 'danger',
    });
  });

  it('offers a retry after a lost connection or an unexpected failure', () => {
    const offline = viewOfFailure(new TypeError('Network request failed'));
    const unexpected = viewOfFailure(new DomainFailure(CommonErrors.Unexpected()));

    expect(offline).toMatchObject({ status: 'failed', reasonKey: 'network', retryable: true });
    expect(unexpected).toMatchObject({
      status: 'failed',
      reasonKey: 'unexpected',
      retryable: true,
    });
    expect(offline.haptic).toBe('actionFailed');
  });
});
