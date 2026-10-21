import { createHsnEntry, isServiceCode, type HsnEntry } from './hsn';
import { HSN_GOODS_SEED } from './hsn-master-goods';
import { HSN_SERVICES_SEED } from './hsn-master-services';
import { GST_START_DATE, type HsnSeed } from './hsn-seed-types';
import { nextDay } from './iso-date';
import { type RateScheduleEntry } from './rate-schedule';

export const HSN_MASTER_SEED: readonly HsnSeed[] = [...HSN_GOODS_SEED, ...HSN_SERVICES_SEED];

/** The seeded HSN/SAC master as domain entries (the same rows the migration inserts). */
export function hsnMasterEntries(): HsnEntry[] {
  return HSN_MASTER_SEED.map((s) =>
    createHsnEntry({
      code: s.code,
      description: s.description,
      defaultRateBasisPoints: BigInt(s.rateBp),
      defaultCessBasisPoints: BigInt(s.cessBp ?? 0),
    }),
  );
}

/**
 * Deterministic, UUID-shaped id for a seed row so the in-memory schedule is stable across runs. FNV-1a
 * over the key fills the 128 bits; version and variant nibbles are set so `isUuid` accepts it.
 */
export function seedUuid(key: string): string {
  const parts: string[] = [];
  for (let round = 0; round < 4; round += 1) {
    let hash = (0x811c9dc5 ^ (round * 0x9e3779b1)) >>> 0;
    for (let i = 0; i < key.length; i += 1) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    parts.push(hash.toString(16).padStart(8, '0'));
  }
  const hex = parts.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Effective-dated schedule rows derived from the seed: history first, then the current open-ended rate. */
export function rateScheduleSeed(): RateScheduleEntry[] {
  const rows: RateScheduleEntry[] = [];
  for (const s of HSN_MASTER_SEED) {
    const isService = isServiceCode(s.code);
    let currentFrom = GST_START_DATE;
    for (const prior of s.prior ?? []) {
      rows.push({
        id: seedUuid(`${s.code}:${prior.from}`),
        hsnSac: s.code,
        rateBasisPoints: BigInt(prior.rateBp),
        cessBasisPoints: BigInt(prior.cessBp ?? 0),
        effectiveFrom: prior.from,
        effectiveTo: prior.to,
        description: s.description,
        isService,
      });
      currentFrom = nextDay(prior.to);
    }
    rows.push({
      id: seedUuid(`${s.code}:${currentFrom}`),
      hsnSac: s.code,
      rateBasisPoints: BigInt(s.rateBp),
      cessBasisPoints: BigInt(s.cessBp ?? 0),
      effectiveFrom: currentFrom,
      effectiveTo: null,
      description: s.description,
      isService,
    });
  }
  return rows;
}
