import { Money } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalQrMessage, decodeQrToken, encodeQrToken, qrLink } from './qr-payload';
import { buildUpiIntent } from './upi';

const claims = {
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  invoiceId: '11111111-1111-4111-8111-111111111111',
  grandTotalMinor: 118_000n,
  issueDate: '2026-04-10',
};
const signature = 'ab'.repeat(32);

describe('QR payload', () => {
  it('signs a versioned, domain-separated message', () => {
    expect(canonicalQrMessage(claims)).toBe(
      'pravah-invoice|v1|aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa|11111111-1111-4111-8111-111111111111|118000|2026-04-10',
    );
  });

  it('round-trips the token, bare or inside the printed link (property)', () => {
    fc.assert(
      fc.property(fc.uuid({ version: 4 }), fc.bigInt({ min: 0n, max: 10n ** 15n }), (invoiceId, total) => {
        const token = encodeQrToken({ claims: { ...claims, invoiceId, grandTotalMinor: total }, signature });
        const bare = decodeQrToken(token);
        const linked = decodeQrToken(`${qrLink('https://pravah.app/', token)}?utm=print`);
        expect(bare.ok && bare.value.claims).toEqual({ ...claims, invoiceId, grandTotalMinor: total });
        expect(linked).toEqual(bare);
      }),
    );
  });

  it('refuses malformed codes (shape only: the signer checks authenticity)', () => {
    const token = encodeQrToken({ claims, signature });
    const [body = ''] = token.split('.');
    for (const bad of ['', 'garbage', `${body}.xyz`, `${body}.${'AB'.repeat(32)}`, `.${signature}`, `${body}x.${signature}`]) {
      const decoded = decodeQrToken(bad);
      expect(!decoded.ok && decoded.error.code).toBe('SALES_QR_INVALID');
    }
    expect(qrLink('https://pravah.app///', 'abc')).toBe('https://pravah.app/q/abc');
  });
});

describe('UPI intent', () => {
  const input = {
    payeeVpa: 'chaipoint@okaxis',
    payeeName: 'Chai Point & Co',
    amount: Money.of(118_050, 'INR'),
    note: 'Invoice INV/2026-27/0042',
    reference: 'INV/2026-27/0042',
  };

  it('builds the NPCI deep link with encoded values and a fixed amount', () => {
    expect(buildUpiIntent(input)).toEqual({
      ok: true,
      value:
        'upi://pay?pa=chaipoint%40okaxis&pn=Chai%20Point%20%26%20Co&am=1180.50&cu=INR&tn=Invoice%20INV%2F2026-27%2F0042&tr=INV2026270042',
    });
    const merchant = buildUpiIntent({ ...input, merchantCode: '5812' });
    expect(merchant.ok && merchant.value.endsWith('&mc=5812')).toBe(true);
  });

  it('refuses bad payees, foreign currency and non-positive amounts', () => {
    const cases = [
      { ...input, payeeVpa: 'not-a-vpa' },
      { ...input, payeeName: ' ' },
      { ...input, amount: Money.of(100, 'USD') },
      { ...input, amount: Money.of(0, 'INR') },
      { ...input, reference: '///' },
      { ...input, merchantCode: '58' },
    ];
    for (const c of cases) {
      const built = buildUpiIntent(c);
      expect(!built.ok && built.error.code).toBe('SALES_UPI_INVALID');
    }
  });
});
