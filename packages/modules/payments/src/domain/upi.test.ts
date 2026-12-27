import { Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { buildUpiIntent, validateVpa } from './upi';
import { inr } from './test-support';

describe('validateVpa', () => {
  it('accepts handle@psp and lower-cases it', () => {
    expect(validateVpa(' ChaiPoint@okicici ')).toEqual({ ok: true, value: 'chaipoint@okicici' });
    expect(validateVpa('shop.pune-1@ybl').ok).toBe(true);
  });

  it('refuses malformed addresses', () => {
    for (const vpa of ['', 'nohandle', '@ybl', 'a@', 'x@1bank', 'spaces in@ybl']) {
      const result = validateVpa(vpa);
      expect(!result.ok && result.error.code).toBe('PAYMENTS_UPI_VPA_INVALID');
    }
  });
});

describe('buildUpiIntent', () => {
  it('builds the NPCI deep link with amount, note and reference, percent-encoded', () => {
    const intent = buildUpiIntent({
      vpa: 'chaipoint@okicici',
      payeeName: 'Chai Point (Pune)',
      amount: inr(123_450),
      note: 'Invoice INV/2026-27/0042',
      reference: 'INV/2026-27/0042',
    });
    expect(intent).toEqual({
      ok: true,
      value:
        'upi://pay?pa=chaipoint%40okicici&pn=Chai%20Point%20%28Pune%29&am=1234.50&cu=INR&tn=Invoice%20INV%2F2026-27%2F0042&tr=INV%2F2026-27%2F0042',
    });
  });

  it('omits the amount for a static shop QR and skips empty note and reference', () => {
    const intent = buildUpiIntent({
      vpa: 'shop@ybl',
      payeeName: 'Sharma Kirana',
      amount: null,
      note: '  ',
      reference: null,
    });
    expect(intent.ok && intent.value).toBe('upi://pay?pa=shop%40ybl&pn=Sharma%20Kirana&cu=INR');
  });

  it('refuses non-INR, non-positive amounts and a blank payee name', () => {
    const base = { vpa: 'shop@ybl', payeeName: 'Shop', note: null, reference: null };
    expect(buildUpiIntent({ ...base, amount: Money.of(100, 'USD') }).ok).toBe(false);
    expect(buildUpiIntent({ ...base, amount: inr(0) }).ok).toBe(false);
    expect(buildUpiIntent({ ...base, payeeName: ' ', amount: null }).ok).toBe(false);
    expect(buildUpiIntent({ ...base, vpa: 'bad', amount: null }).ok).toBe(false);
  });
});
