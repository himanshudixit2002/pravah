import { err, ok, type Result } from '@pravah/kernel';
import { AuditErrors } from './errors';

/** Longest textual address: an IPv6 address with a dotted-quad tail (`ffff:...:ffff:255.255.255.255`). */
export const IP_MAX_LENGTH = 45;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_CHARS = /^[0-9a-f:]*$/i;

/**
 * True for a plain IPv4 or IPv6 address, including the IPv4-mapped form (`::ffff:203.0.113.9`)
 * that Node reports from dual-stack listeners and that Postgres `inet` accepts. Ports, zone ids
 * and prefix lengths are rejected: the log stores the address of one host.
 */
export function isIpAddress(value: string): boolean {
  if (value.length === 0 || value.length > IP_MAX_LENGTH) return false;
  if (IPV4.test(value)) return true;
  return isIpv6(value);
}

function isIpv6(value: string): boolean {
  const lastColon = value.lastIndexOf(':');
  if (lastColon < 0) return false;
  let head = value;
  let tailGroups = 0;
  const tail = value.slice(lastColon + 1);
  if (tail.includes('.')) {
    // a dotted quad stands for the last two 16-bit groups
    if (!IPV4.test(tail)) return false;
    head = value.slice(0, lastColon + 1);
    tailGroups = 2;
  }
  if (!IPV6_CHARS.test(head) || head.includes(':::')) return false;
  if (head.startsWith(':') && !head.startsWith('::')) return false;
  if (tailGroups === 0 && head.endsWith(':') && !head.endsWith('::')) return false;
  const doubleColons = head.split('::').length - 1;
  if (doubleColons > 1) return false;
  const groups = head.split(':').filter((group) => group.length > 0);
  if (!groups.every((group) => group.length <= 4)) return false;
  const total = groups.length + tailGroups;
  // `::` stands for at least one group of zeros, so at most seven are written out next to it
  return doubleColons === 1 ? total <= 7 : total === 8;
}

/** `null` or blank becomes `null`; anything else must be an address, or `AUDIT_INVALID_IP` is returned. */
export function parseIp(raw: string | null | undefined): Result<string | null> {
  if (raw === null || raw === undefined) return ok(null);
  const ip = raw.trim();
  if (ip.length === 0) return ok(null);
  return isIpAddress(ip) ? ok(ip) : err(AuditErrors.InvalidIpAddress({ ip: raw }));
}
