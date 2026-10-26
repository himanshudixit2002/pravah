import { isUuid } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { TaxErrors } from './errors';
import {
  MAX_HSN_SUGGESTIONS,
  chapterOf,
  createHsnEntry,
  isServiceCode,
  isValidHsnCode,
  normalizeHsnCode,
  scoreHsnMatch,
  suggestHsn,
} from './hsn';
import { HSN_MASTER_SEED, hsnMasterEntries, rateScheduleSeed, seedUuid } from './hsn-master-data';
import { GST_2_START_DATE, GST_START_DATE } from './hsn-seed-types';
import { STANDARD_GST_RATES_BP } from './tax-types';

const master = hsnMasterEntries();

/** The first item, or a failed test: narrows without a non-null assertion. */
function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('expected at least one item');
  return item;
}

describe('HSN codes', () => {
  it('normalizes and validates', () => {
    expect(normalizeHsnCode(' 0902 ')).toEqual({ ok: true, value: '0902' });
    expect(normalizeHsnCode('09 02 10')).toEqual({ ok: true, value: '090210' });
    expect(normalizeHsnCode('9')).toEqual(expect.objectContaining({ ok: false }));
    const tooLong = normalizeHsnCode('123456789');
    expect(!tooLong.ok && tooLong.error.code).toBe(TaxErrors.InvalidHsn.code);
    expect(isValidHsnCode('99')).toBe(true);
    expect(isValidHsnCode('abcd')).toBe(false);
    expect(isValidHsnCode(1234)).toBe(false);
    expect(chapterOf('998314')).toBe('99');
    expect(isServiceCode('998314')).toBe(true);
    expect(isServiceCode('0902')).toBe(false);
    const entry = createHsnEntry({
      code: '998314',
      description: 'Software',
      defaultRateBasisPoints: 1800n,
    });
    expect(entry).toEqual({
      code: '998314',
      description: 'Software',
      defaultRateBasisPoints: 1800n,
      defaultCessBasisPoints: 0n,
      isService: true,
      chapter: '99',
    });
  });
});

describe('seeded master', () => {
  it('is a representative set with unique, valid codes and standard rates', () => {
    expect(master.length).toBeGreaterThanOrEqual(150);
    expect(new Set(master.map((e) => e.code)).size).toBe(master.length);
    for (const e of master) {
      expect(isValidHsnCode(e.code)).toBe(true);
      expect(e.description.length).toBeGreaterThanOrEqual(3);
      expect(e.isService).toBe(e.code.startsWith('99'));
      expect(e.chapter).toBe(e.code.slice(0, 2));
      expect(
        STANDARD_GST_RATES_BP.includes(e.defaultRateBasisPoints) ||
          [150n].includes(e.defaultRateBasisPoints),
      ).toBe(true);
      expect(e.defaultCessBasisPoints >= 0n).toBe(true);
    }
    const chapters = new Set(master.map((e) => e.chapter));
    for (const chapter of [
      '04',
      '09',
      '10',
      '15',
      '19',
      '22',
      '30',
      '33',
      '52',
      '62',
      '64',
      '71',
      '84',
      '85',
      '87',
      '99',
    ]) {
      expect(chapters.has(chapter)).toBe(true);
    }
    expect(master.filter((e) => e.isService).length).toBeGreaterThanOrEqual(40);
    expect(master.filter((e) => e.defaultCessBasisPoints > 0n).length).toBeGreaterThanOrEqual(3);
  });

  it('derives an effective-dated schedule: history rows close the day before the current rate starts', () => {
    const rows = rateScheduleSeed();
    const codes = new Set(rows.map((r) => r.hsnSac));
    expect(codes.size).toBe(master.length);
    const butter = rows
      .filter((r) => r.hsnSac === '0405')
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    expect(butter.map((r) => [r.effectiveFrom, r.effectiveTo, r.rateBasisPoints])).toEqual([
      [GST_START_DATE, '2025-09-21', 1200n],
      [GST_2_START_DATE, null, 500n],
    ]);
    const tea = rows.filter((r) => r.hsnSac === '0902');
    expect(tea).toHaveLength(1);
    expect(tea[0]).toMatchObject({
      effectiveFrom: GST_START_DATE,
      effectiveTo: null,
      rateBasisPoints: 500n,
      isService: false,
    });
    const aerated = rows.find((r) => r.hsnSac === '220210' && r.effectiveTo === null);
    expect(aerated?.rateBasisPoints).toBe(4000n);
    expect(rows.find((r) => r.hsnSac === '220210' && r.effectiveTo !== null)?.cessBasisPoints).toBe(
      1200n,
    );
    for (const r of rows) {
      expect(isUuid(r.id)).toBe(true);
      expect(r.isService).toBe(r.hsnSac.startsWith('99'));
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.length).toBeGreaterThan(master.length + 50);
    expect(HSN_MASTER_SEED.every((s) => (s.prior ?? []).every((h) => h.from <= h.to))).toBe(true);
  });

  it('seed ids are deterministic and uuid-shaped', () => {
    expect(seedUuid('a')).toBe(seedUuid('a'));
    expect(seedUuid('a')).not.toBe(seedUuid('b'));
    expect(isUuid(seedUuid('0902:2017-07-01'))).toBe(true);
  });
});

describe('suggestHsn', () => {
  it('ranks exact codes, prefixes and description words', () => {
    expect(suggestHsn(master, '0902', 3)[0]?.code).toBe('0902');
    expect(suggestHsn(master, '09', 5).every((e) => e.code.startsWith('09'))).toBe(true);
    expect(suggestHsn(master, '09021010', 2)[0]?.code).toBe('0902');
    const tea = suggestHsn(master, 'tea');
    expect(tea[0]?.code).toBe('0902');
    expect(tea.length).toBeGreaterThan(1);
    expect(suggestHsn(master, 'software development')[0]?.code).toBe('998314');
    expect(suggestHsn(master, 'mobile phone')[0]?.code).toBe('8517');
    expect(suggestHsn(master, 'air cond')[0]?.code).toBe('8415');
    expect(suggestHsn(master, 'hairdress')[0]?.code).toBe('999721');
  });

  it('is empty for blank or unmatched queries and honours the limit', () => {
    expect(suggestHsn(master, '')).toEqual([]);
    expect(suggestHsn(master, '   ')).toEqual([]);
    expect(suggestHsn(master, 'zzzzqqq')).toEqual([]);
    expect(suggestHsn(master, '-/-')).toEqual([]);
    expect(suggestHsn(master, 'oil', 2)).toHaveLength(2);
    expect(suggestHsn(master, 'oil', 0)).toEqual([]);
    expect(suggestHsn(master, 'a', 1000).length).toBeLessThanOrEqual(MAX_HSN_SUGGESTIONS);
    expect(scoreHsnMatch(first(master), '')).toBe(0);
    expect(
      scoreHsnMatch(
        createHsnEntry({ code: '1234', description: 'x', defaultRateBasisPoints: 0n }),
        '23',
      ),
    ).toBe(300);
    expect(
      scoreHsnMatch(
        createHsnEntry({ code: '1234', description: 'x', defaultRateBasisPoints: 0n }),
        '99',
      ),
    ).toBe(0);
  });
});
