import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { maskBankAccount } from './gateway-account';
import { inr } from './test-support';
import { splitForRoute } from './transfer';

describe('splitForRoute', () => {
  it('takes the platform fee in basis points, rounded half up', () => {
    const split = splitForRoute(inr(118_000), 200n);
    expect(split.platformFee.equals(inr(2_360))).toBe(true);
    expect(split.transfer.equals(inr(115_640))).toBe(true);
    expect(splitForRoute(inr(25), 200n).platformFee.equals(inr(1))).toBe(true);
    expect(splitForRoute(inr(5_000), 0n).transfer.equals(inr(5_000))).toBe(true);
    expect(() => splitForRoute(inr(1), 10_001n)).toThrow(RangeError);
  });

  it('never loses or invents a paisa (property)', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.bigInt({ min: 0n, max: 10_000n }),
        (amount, bp) => {
          const { transfer, platformFee } = splitForRoute(inr(amount), bp);
          expect(transfer.add(platformFee).equals(inr(amount))).toBe(true);
          expect(platformFee.isNegative() || transfer.isNegative()).toBe(false);
        },
      ),
    );
  });
});

describe('maskBankAccount', () => {
  it('keeps only the IFSC, the last four digits and the beneficiary', () => {
    expect(
      maskBankAccount({
        accountNumber: '1234 5678 9012',
        ifsc: 'hdfc0001234',
        beneficiaryName: ' Chai  Point ',
      }),
    ).toEqual({
      ok: true,
      value: { ifsc: 'HDFC0001234', accountLast4: '9012', beneficiaryName: 'Chai Point' },
    });
  });

  it('refuses malformed account numbers, IFSC codes and names', () => {
    const base = { accountNumber: '123456789012', ifsc: 'HDFC0001234', beneficiaryName: 'Shop' };
    const fields = [
      maskBankAccount({ ...base, accountNumber: '12AB' }),
      maskBankAccount({ ...base, ifsc: 'HDFC1001234' }),
      maskBankAccount({ ...base, beneficiaryName: 'X' }),
    ].map((r) => (!r.ok ? r.error.details.field : null));
    expect(fields).toEqual(['accountNumber', 'ifsc', 'beneficiaryName']);
  });
});
