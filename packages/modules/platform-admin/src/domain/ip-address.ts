/**
 * IP addresses in exactly the text form Postgres `host(inet)` prints, so a value normalised here
 * equals the one `app.admin_normalize_blocklist_value('ip', ...)` stores. Single hosts only: no
 * prefix lengths, no zone ids.
 */

const IPV4_OCTET = /^\d{1,3}$/;
/** Inside an IPv6 address Postgres rejects leading zeros in the embedded IPv4 part. */
const EMBEDDED_OCTET = /^(0|[1-9]\d{0,2})$/;
const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;

function parseIpv4(text: string, octetPattern: RegExp): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!octetPattern.test(part)) return null;
    const value = Number.parseInt(part, 10);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

function parseGroups(text: string): number[] | null {
  if (text.length === 0) return [];
  const groups: number[] = [];
  const parts = text.split(':');
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    if (i === parts.length - 1 && part.includes('.')) {
      const v4 = parseIpv4(part, EMBEDDED_OCTET);
      if (v4 === null) return null;
      groups.push(((v4[0] ?? 0) << 8) | (v4[1] ?? 0), ((v4[2] ?? 0) << 8) | (v4[3] ?? 0));
    } else {
      if (!HEX_GROUP.test(part)) return null;
      groups.push(Number.parseInt(part, 16));
    }
  }
  return groups;
}

/** Eight 16-bit words, or null when the text is not a valid IPv6 host address. */
function parseIpv6(text: string): number[] | null {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  // an embedded IPv4 part may only end the address
  if (halves.length === 2 && (halves[0] ?? '').includes('.')) return null;
  const head = parseGroups(halves[0] ?? '');
  if (head === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = parseGroups(halves[1] ?? '');
  if (tail === null) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

/** The longest run of zero words (first on ties), only when at least two words long. */
function longestZeroRun(words: readonly number[]): { base: number; len: number } | null {
  let best: { base: number; len: number } | null = null;
  let base = -1;
  for (let i = 0; i <= words.length; i += 1) {
    if (i < words.length && words[i] === 0) {
      if (base === -1) base = i;
      continue;
    }
    if (base !== -1) {
      const len = i - base;
      if (len >= 2 && (best === null || len > best.len)) best = { base, len };
      base = -1;
    }
  }
  return best;
}

function formatIpv6(words: readonly number[]): string {
  const run = longestZeroRun(words);
  const w = (i: number) => words[i] ?? 0;
  // Postgres prints IPv4-compatible (words 0-5 zero, word 6 non-zero) and IPv4-mapped
  // (words 0-4 zero, word 5 = ffff) addresses with a dotted quad tail.
  if (run !== null && run.base === 0 && (run.len === 6 || (run.len === 5 && w(5) === 0xffff))) {
    const quad = `${w(6) >> 8}.${w(6) & 0xff}.${w(7) >> 8}.${w(7) & 0xff}`;
    return run.len === 6 ? `::${quad}` : `::ffff:${quad}`;
  }
  const hex = (from: number, to: number) =>
    words
      .slice(from, to)
      .map((x) => x.toString(16))
      .join(':');
  if (run === null) return hex(0, 8);
  return `${hex(0, run.base)}::${hex(run.base + run.len, 8)}`;
}

/** Canonical text of an IPv4 or IPv6 host address, or null when invalid. */
export function normalizeIpAddress(raw: string): string | null {
  const text = raw.trim();
  if (text.length === 0 || /[\s/%]/.test(text)) return null;
  if (!text.includes(':')) {
    const v4 = parseIpv4(text, IPV4_OCTET);
    return v4 === null ? null : v4.join('.');
  }
  const v6 = parseIpv6(text);
  return v6 === null ? null : formatIpv6(v6);
}
