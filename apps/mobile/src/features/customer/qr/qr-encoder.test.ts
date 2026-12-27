import {
  alignmentPositions,
  dataCodewords,
  encodeQr,
  formatBits,
  gfMultiply,
  maskApplies,
  penaltyScore,
  rawDataModules,
  reedSolomonDivisor,
  reedSolomonRemainder,
  smallestVersion,
  utf8Bytes,
  versionBits,
  type QrMatrix,
} from './qr-encoder';

/**
 * "PRAVAH", level M, mask 2, as produced by the reference encoder the web app uses (node-qrcode):
 * pinned so a change to placement, interleaving or format bits cannot pass unnoticed.
 */
const PRAVAH_M_MASK2 = [
  '#######...##..#######',
  '#.....#..##.#.#.....#',
  '#.###.#.##.#..#.###.#',
  '#.###.#.#...#.#.###.#',
  '#.###.#.#..##.#.###.#',
  '#.....#.##..#.#.....#',
  '#######.#.#.#.#######',
  '........#..##........',
  '#.#####.....#.#####..',
  '.....#..#...#..#..##.',
  '...##.#..#.#.#..#..#.',
  '.#####.........####..',
  '###...###..#.#..#.#..',
  '........##.#####..##.',
  '#######.....#.##.###.',
  '#.....#.#.######.##.#',
  '#.###.#.###.#..#####.',
  '#.###.#.#.#.#..#.##..',
  '#.###.#.#.##.#.......',
  '#.....#...#......##..',
  '#######.#.##.#.#..##.',
];

function render(modules: QrMatrix): string[] {
  return modules.map((row) => row.map((dark) => (dark ? '#' : '.')).join(''));
}

describe('encodeQr', () => {
  it('matches the reference encoder module for module', () => {
    const code = encodeQr('PRAVAH', { level: 'M', mask: 2 });

    expect(code.version).toBe(1);
    expect(render(code.modules)).toEqual(PRAVAH_M_MASK2);
  });

  it('picks the smallest version that fits and sizes the matrix 17 + 4v', () => {
    const payload = `https://pravah.in/q/${'a'.repeat(140)}.${'f'.repeat(64)}`;
    const code = encodeQr(payload);

    expect(code.version).toBe(smallestVersion(utf8Bytes(payload).length, 'M'));
    expect(code.modules).toHaveLength(17 + 4 * code.version);
    for (const row of code.modules) expect(row).toHaveLength(code.modules.length);
  });

  it('draws the three finder patterns with their separators', () => {
    const { modules } = encodeQr('voucher', { level: 'Q' });
    const size = modules.length;
    const finder = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######'];
    const at = (x0: number, y0: number) =>
      finder.map((_, dy) =>
        Array.from({ length: 7 }, (_unused, dx) => (modules[y0 + dy]?.[x0 + dx] ? '#' : '.')).join(
          '',
        ),
      );

    expect(at(0, 0)).toEqual(finder);
    expect(at(size - 7, 0)).toEqual(finder);
    expect(at(0, size - 7)).toEqual(finder);
    expect(modules[7]?.slice(0, 8).some(Boolean)).toBe(false);
  });

  it('keeps the timing patterns alternating', () => {
    const { modules } = encodeQr('timing check', { level: 'L' });
    const size = modules.length;
    for (let i = 8; i < size - 8; i += 1) {
      expect(modules[6]?.[i]).toBe(i % 2 === 0);
      expect(modules[i]?.[6]).toBe(i % 2 === 0);
    }
  });

  it('chooses the mask with the lowest penalty when none is forced', () => {
    const text = 'PRV-2026-XYZ';
    const chosen = encodeQr(text);
    const scores = Array.from({ length: 8 }, (_, mask) =>
      penaltyScore(encodeQr(text, { mask }).modules),
    );

    expect(scores[chosen.mask]).toBe(Math.min(...scores));
  });

  it('encodes non-ASCII text as UTF-8 and refuses text beyond version 40', () => {
    expect(utf8Bytes('₹')).toEqual([0xe2, 0x82, 0xb9]);
    expect(utf8Bytes('हि')).toEqual([0xe0, 0xa4, 0xb9, 0xe0, 0xa4, 0xbf]);
    expect(() => encodeQr('x'.repeat(3000), { level: 'H' })).toThrow(RangeError);
  });
});

describe('symbol tables', () => {
  it('knows the data capacity of known versions', () => {
    expect(rawDataModules(1)).toBe(208);
    expect(rawDataModules(7)).toBe(1568);
    expect(dataCodewords(1, 'L')).toBe(19);
    expect(dataCodewords(1, 'M')).toBe(16);
    expect(dataCodewords(10, 'Q')).toBe(154);
    expect(dataCodewords(40, 'H')).toBe(1276);
  });

  it('places alignment patterns where the standard puts them', () => {
    expect(alignmentPositions(1)).toEqual([]);
    expect(alignmentPositions(2)).toEqual([6, 18]);
    expect(alignmentPositions(7)).toEqual([6, 22, 38]);
    expect(alignmentPositions(32)).toEqual([6, 34, 60, 86, 112, 138]);
    expect(alignmentPositions(40)).toEqual([6, 30, 58, 86, 114, 142, 170]);
  });

  it('computes format and version information with their BCH codes', () => {
    expect(formatBits('M', 0)).toBe(0x5412);
    expect(formatBits('L', 4)).toBe(0x662f);
    expect(formatBits('L', 7)).toBe(0x6976);
    expect(formatBits('Q', 0)).toBe(0x355f);
    expect(formatBits('H', 7)).toBe(0x083b);
    expect(versionBits(7)).toBe(0x07c94);
    expect(versionBits(40)).toBe(0x28c69);
  });

  it('implements the mask conditions', () => {
    expect(maskApplies(0, 0, 0)).toBe(true);
    expect(maskApplies(1, 5, 2)).toBe(true);
    expect(maskApplies(2, 4, 0)).toBe(false);
    expect(maskApplies(5, 0, 7)).toBe(true);
    expect(() => maskApplies(8, 0, 0)).toThrow(RangeError);
  });
});

describe('Reed-Solomon over GF(256)', () => {
  it('multiplies in the field', () => {
    expect(gfMultiply(0, 0x53)).toBe(0);
    expect(gfMultiply(1, 0x53)).toBe(0x53);
    expect(gfMultiply(0x02, 0x80)).toBe(0x1d);
    expect(gfMultiply(0x53, 0xca)).toBe(gfMultiply(0xca, 0x53));
  });

  it('builds the degree-7 generator and the version 1-M error correction of a known message', () => {
    expect(reedSolomonDivisor(7)).toEqual([127, 122, 154, 164, 11, 68, 117]);
    // ISO/IEC 18004 annex I: "01234567" in version 1-M.
    const data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17];
    expect(reedSolomonRemainder(data, reedSolomonDivisor(10))).toEqual([
      165, 36, 212, 193, 237, 54, 199, 135, 44, 85,
    ]);
  });
});
