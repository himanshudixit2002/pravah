import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type BlocklistKind } from '../../domain/blocklist';
import { type BlocklistLookup } from '../../domain/ports';

export interface BlocklistLookupFixture {
  readonly lookup: BlocklistLookup;
  /** Seeds an entry the way an admin would add it (raw value; the adapter normalises). */
  block(kind: BlocklistKind, raw: string, expiresAt?: Date | null): void | Promise<void>;
  /** The adapter's "now", to seed entries that already expired. */
  readonly now: Date;
}

/**
 * Behaviour every `BlocklistLookup` shares, for rewards' and engagement's fakes too: normalised
 * matching, invalid candidates never match, expired entries never match, stable order.
 */
export const blocklistLookupContract: ContractSuite<BlocklistLookupFixture> = (factory) => {
  it('matches every spelling of a blocked phone, once, with the normalised value', async () => {
    const f = await factory();
    await f.block('phone', '+91 98765 43210');
    const matches = await f.lookup.match([
      { kind: 'phone', value: '098765-43210' },
      { kind: 'phone', value: '9876543210' },
    ]);
    expect(matches.ok).toBe(true);
    if (!matches.ok) return;
    expect(matches.value).toHaveLength(1);
    expect(matches.value[0]).toMatchObject({
      kind: 'phone',
      value: '+919876543210',
      expiresAt: null,
    });
    expect(typeof matches.value[0]?.entryId).toBe('string');
  });

  it('answers nothing for clean, invalid or empty candidates', async () => {
    const f = await factory();
    await f.block('email', 'fraud@example.com');
    expect(await f.lookup.match([])).toEqual({ ok: true, value: [] });
    const clean = await f.lookup.match([
      { kind: 'email', value: 'someone@example.com' },
      { kind: 'ip', value: 'not-an-ip' },
      { kind: 'phone', value: 'fraud@example.com' },
    ]);
    expect(clean).toEqual({ ok: true, value: [] });
  });

  it('ignores expired entries', async () => {
    const f = await factory();
    await f.block('device', 'dev-old', new Date(f.now.getTime() - 1000));
    await f.block('device', 'dev-new', new Date(f.now.getTime() + 3_600_000));
    const matches = await f.lookup.match([
      { kind: 'device', value: 'dev-old' },
      { kind: 'device', value: 'dev-new' },
    ]);
    expect(matches.ok && matches.value.map((m) => m.value)).toEqual(['dev-new']);
  });

  it('matches several kinds at once, ordered by kind then value', async () => {
    const f = await factory();
    await f.block('user', 'aaaaaaaa-0000-4000-8000-000000000001');
    await f.block('email', 'b@example.com');
    await f.block('email', 'a@example.com');
    await f.block('ip', '2001:db8::1');
    const matches = await f.lookup.match([
      { kind: 'user', value: 'AAAAAAAA-0000-4000-8000-000000000001' },
      { kind: 'email', value: 'B@Example.com' },
      { kind: 'email', value: 'a@example.com' },
      { kind: 'ip', value: '2001:0db8:0:0:0:0:0:1' },
    ]);
    expect(matches.ok && matches.value.map((m) => `${m.kind}:${m.value}`)).toEqual([
      'email:a@example.com',
      'email:b@example.com',
      'ip:2001:db8::1',
      'user:aaaaaaaa-0000-4000-8000-000000000001',
    ]);
  });
};
