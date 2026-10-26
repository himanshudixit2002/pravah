import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BLOCKLIST_KINDS,
  isBlocklistEntryActive,
  matchBlocklist,
  normalizeBlocklistValue,
  normalizeCandidates,
  validateBlocklistEntry,
  type BlocklistEntry,
} from './blocklist';
import { normalizeIpAddress } from './ip-address';

const NOW = new Date('2026-06-03T00:00:00.000Z');

function entry(overrides: Partial<BlocklistEntry>): BlocklistEntry {
  return {
    id: '4d4d4d4d-0000-4000-8000-000000000001',
    kind: 'phone',
    value: '+919876543210',
    reason: 'Claim fraud',
    addedBy: null,
    expiresAt: null,
    riskSignalId: null,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('normalizeBlocklistValue', () => {
  it('turns Indian phone spellings into one E.164 value', () => {
    for (const raw of [
      '98765 43210',
      '+91 98765-43210',
      '09876543210',
      '919876543210',
      '0091 9876543210',
    ]) {
      expect(normalizeBlocklistValue('phone', raw)).toBe('+919876543210');
    }
    expect(normalizeBlocklistValue('phone', '+44 20 7946 0958')).toBe('+442079460958');
    expect(normalizeBlocklistValue('phone', '12345')).toBeNull();
    expect(normalizeBlocklistValue('phone', '+91 12345 67890')).toBeNull();
  });

  it('lower-cases emails and trims devices and user ids', () => {
    expect(normalizeBlocklistValue('email', '  Fraud@Example.COM ')).toBe('fraud@example.com');
    expect(normalizeBlocklistValue('email', 'not-an-email')).toBeNull();
    expect(normalizeBlocklistValue('device', '  Device-AbC  ')).toBe('Device-AbC');
    expect(normalizeBlocklistValue('device', '   ')).toBeNull();
    expect(normalizeBlocklistValue('device', 'd'.repeat(201))).toBeNull();
    expect(normalizeBlocklistValue('user', ' AAAAAAAA-0000-4000-8000-000000000001 ')).toBe(
      'aaaaaaaa-0000-4000-8000-000000000001',
    );
    expect(normalizeBlocklistValue('user', 'user-1')).toBeNull();
  });

  it('is idempotent for every kind (normalising twice changes nothing)', () => {
    const samples: Record<(typeof BLOCKLIST_KINDS)[number], string[]> = {
      phone: ['98765 43210', '+442079460958'],
      email: ['A@B.co'],
      device: [' x '],
      ip: ['2001:0DB8::0001', '010.001.000.009'],
      user: ['AAAAAAAA-0000-4000-8000-000000000001'],
    };
    for (const kind of BLOCKLIST_KINDS) {
      for (const raw of samples[kind]) {
        const once = normalizeBlocklistValue(kind, raw);
        expect(once).not.toBeNull();
        expect(normalizeBlocklistValue(kind, once ?? '')).toBe(once);
      }
    }
  });
});

describe('normalizeIpAddress (Postgres host(inet) text)', () => {
  it.each([
    ['1.2.3.4', '1.2.3.4'],
    ['192.168.001.010', '192.168.1.10'],
    ['2001:0DB8:0000:0000:0000:0000:0000:0001', '2001:db8::1'],
    ['fe80::1:0:0:0:1', 'fe80:0:0:1::1'],
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
    ['0:0:0:0:0:0:0:0', '::'],
    ['::1', '::1'],
    ['::ffff:1.2.3.4', '::ffff:1.2.3.4'],
    ['::FFFF:0102:0304', '::ffff:1.2.3.4'],
    ['::0.1.0.0', '::0.1.0.0'],
    ['::1.2.3.4', '::1.2.3.4'],
    ['::0.0.0.2', '::2'],
    ['::ffff', '::ffff'],
    ['::ffff:0:1', '::ffff:0.0.0.1'],
    ['0:0:0:0:1::', '::1:0:0:0'],
    ['0:0:1:0:0:1:0:0', '::1:0:0:1:0:0'],
    ['1:0:0:2:0:0:0:3', '1:0:0:2::3'],
    ['1::2:3:4:5:6:7', '1:0:2:3:4:5:6:7'],
    ['1:2:3:4:5:6:7::', '1:2:3:4:5:6:7:0'],
    ['1:2:3:4:5:6:1.2.3.4', '1:2:3:4:5:6:102:304'],
    ['64:ff9b::1.2.3.4', '64:ff9b::102:304'],
    ['0:1:0:1:0:1:0:1', '0:1:0:1:0:1:0:1'],
  ])('%s -> %s', (raw, expected) => {
    expect(normalizeIpAddress(raw)).toBe(expected);
  });

  it.each([
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '1.2.3.4/24',
    'fe80::1%eth0',
    '::ffff:192.168.001.001',
    '00001::',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::',
    '1:::2',
    '1.2.3.4::',
    'hello',
    '',
  ])('refuses %s', (raw) => {
    expect(normalizeIpAddress(raw)).toBeNull();
  });

  it('round-trips every IPv4 address unchanged', () => {
    fc.assert(
      fc.property(fc.ipV4(), (ip) => {
        expect(normalizeIpAddress(ip)).toBe(ip);
      }),
    );
  });

  it('accepts every RFC 3986 IPv6 address and reaches a fixed point', () => {
    fc.assert(
      fc.property(fc.ipV6(), (ip) => {
        const once = normalizeIpAddress(ip);
        expect(once).not.toBeNull();
        expect(normalizeIpAddress(once ?? '')).toBe(once);
        expect(once).toBe(once?.toLowerCase());
      }),
    );
  });
});

describe('matching', () => {
  const entries = [
    entry({}),
    entry({ id: 'e2', kind: 'device', value: 'dev-9' }),
    entry({
      id: 'e3',
      kind: 'email',
      value: 'old@example.com',
      expiresAt: new Date('2026-06-02T00:00:00.000Z'),
    }),
  ];

  it('matches normalised candidates against active entries only', () => {
    const matches = matchBlocklist(
      entries,
      [
        { kind: 'phone', value: '098765 43210' },
        { kind: 'device', value: ' dev-9 ' },
        { kind: 'email', value: 'OLD@example.com' },
        { kind: 'ip', value: 'garbage' },
      ],
      NOW,
    );
    // ordered by kind, then value: device before phone
    expect(matches.map((m) => m.entryId)).toEqual(['e2', '4d4d4d4d-0000-4000-8000-000000000001']);
    expect(matches[1]).toEqual({
      entryId: '4d4d4d4d-0000-4000-8000-000000000001',
      kind: 'phone',
      value: '+919876543210',
      reason: 'Claim fraud',
      expiresAt: null,
    });
  });

  it('drops invalid and duplicate candidates', () => {
    expect(
      normalizeCandidates([
        { kind: 'phone', value: '9876543210' },
        { kind: 'phone', value: '+91 98765 43210' },
        { kind: 'user', value: 'nope' },
      ]),
    ).toEqual([{ kind: 'phone', value: '+919876543210' }]);
  });

  it('treats entries as active until they expire', () => {
    expect(isBlocklistEntryActive({ expiresAt: null }, NOW)).toBe(true);
    expect(isBlocklistEntryActive({ expiresAt: NOW }, NOW)).toBe(false);
    expect(isBlocklistEntryActive({ expiresAt: new Date(NOW.getTime() + 1) }, NOW)).toBe(true);
  });
});

describe('validateBlocklistEntry', () => {
  it('normalises the value and requires a reason and a future expiry', () => {
    expect(
      validateBlocklistEntry({ kind: 'email', value: 'X@Y.in', reason: 'Spam claims' }, NOW),
    ).toEqual({
      ok: true,
      value: {
        kind: 'email',
        value: 'x@y.in',
        reason: 'Spam claims',
        expiresAt: null,
        riskSignalId: null,
      },
    });
    const badValue = validateBlocklistEntry({ kind: 'ip', value: '1.2.3', reason: 'Bots' }, NOW);
    expect(badValue.ok || badValue.error.code).toBe('ADMIN_BLOCKLIST_VALUE_INVALID');
    const noReason = validateBlocklistEntry({ kind: 'ip', value: '1.2.3.4', reason: '' }, NOW);
    expect(noReason.ok || noReason.error.code).toBe('ADMIN_REASON_REQUIRED');
    const past = validateBlocklistEntry(
      { kind: 'ip', value: '1.2.3.4', reason: 'Bots', expiresAt: NOW },
      NOW,
    );
    expect(past.ok || past.error.code).toBe('ADMIN_BLOCKLIST_VALUE_INVALID');
  });
});
