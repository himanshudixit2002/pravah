import { expect, it } from 'vitest';
import { type QrSigner } from '../../domain/ports';

/** Any `QrSigner`: deterministic lowercase-hex HMAC that rejects every tampered message or signature. */
export function qrSignerContract(factory: () => QrSigner | Promise<QrSigner>): void {
  it('signs deterministically and verifies its own signatures', async () => {
    const signer = await factory();
    const a = await signer.sign('pravah-invoice|v1|org|inv|100|2026-04-10');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await signer.sign('pravah-invoice|v1|org|inv|100|2026-04-10')).toBe(a);
    expect(await signer.verify('pravah-invoice|v1|org|inv|100|2026-04-10', a)).toBe(true);
  });

  it('rejects a changed message, a changed signature and malformed signatures', async () => {
    const signer = await factory();
    const sig = await signer.sign('total|100');
    expect(await signer.verify('total|101', sig)).toBe(false);
    const flipped = `${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`;
    expect(await signer.verify('total|100', flipped)).toBe(false);
    expect(await signer.verify('total|100', sig.toUpperCase())).toBe(false);
    expect(await signer.verify('total|100', 'abc')).toBe(false);
  });
}
