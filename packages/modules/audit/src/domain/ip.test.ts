import { describe, expect, it } from 'vitest';
import { IP_MAX_LENGTH, isIpAddress, parseIp } from './ip';

describe('isIpAddress', () => {
  it('accepts IPv4 and IPv6 host addresses', () => {
    for (const ip of [
      '203.0.113.9',
      '0.0.0.0',
      '255.255.255.255',
      '::',
      '::1',
      '1::',
      'FE80::1',
      '2001:db8::8a2e:370:7334',
      '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      '1:2:3:4:5:6:7::',
    ]) {
      expect(isIpAddress(ip), ip).toBe(true);
    }
  });

  it('accepts IPv6 with a dotted-quad tail, the form Node reports behind dual-stack listeners', () => {
    for (const ip of [
      '::ffff:203.0.113.9',
      '::FFFF:10.0.0.1',
      '::203.0.113.9',
      '64:ff9b::192.0.2.33',
      '1:2:3:4:5:6:203.0.113.9',
      'ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255',
    ]) {
      expect(isIpAddress(ip), ip).toBe(true);
    }
    // the longest textual address fits the column limit exactly
    expect('ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255'.length).toBe(IP_MAX_LENGTH);
  });

  it('rejects junk, ports, zone ids, prefixes and malformed groups', () => {
    for (const ip of [
      '',
      'nope',
      '256.1.1.1',
      '1.2.3',
      '01.2.3.4',
      '1.2.3.4.5',
      '203.0.113.9:80',
      '10.0.0.0/8',
      '2001:db8',
      '1::2::3',
      ':::',
      ':1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:',
      '1:2:3:4:5:6:7:8:9',
      '1:2:3:4:5:6:7:8::',
      '12345::',
      'g::1',
      '::ffff:',
      '::ffff:1.2.3',
      '::ffff:256.0.0.1',
      '1:2:3:4:5:6:7:203.0.113.9',
      '1.2.3.4::',
      '::ffff:203.0.113.9:80',
      '[::1]',
      'fe80::1%eth0',
      '2001:db8::/32',
      'x'.repeat(50),
    ]) {
      expect(isIpAddress(ip), ip).toBe(false);
    }
  });
});

describe('parseIp', () => {
  it('trims, maps blank to null and reports anything else as AUDIT_INVALID_IP', () => {
    expect(parseIp(undefined)).toEqual({ ok: true, value: null });
    expect(parseIp(null)).toEqual({ ok: true, value: null });
    expect(parseIp('   ')).toEqual({ ok: true, value: null });
    expect(parseIp(' ::ffff:203.0.113.9 ')).toEqual({ ok: true, value: '::ffff:203.0.113.9' });
    const bad = parseIp('999.1.1.1');
    expect(!bad.ok && bad.error.code).toBe('AUDIT_INVALID_IP');
    expect(!bad.ok && bad.error.details).toEqual({ ip: '999.1.1.1' });
  });
});
