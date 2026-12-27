/**
 * QR Code encoder (ISO/IEC 18004, model 2): byte mode, versions 1-40, error correction L/M/Q/H,
 * mask chosen by the standard penalty score. The design system draws module matrices
 * (`QrCodeView`) but ships no encoder, and the app may not add a dependency, so voucher payloads
 * signed by the server are encoded here. Pure and deterministic; see `qr-encoder.test.ts`.
 */

export const QR_ERROR_LEVELS = ['L', 'M', 'Q', 'H'] as const;
export type QrErrorLevel = (typeof QR_ERROR_LEVELS)[number];

/** Row-major modules, `true` = dark; the size is 17 + 4 * version. */
export type QrMatrix = readonly (readonly boolean[])[];

export interface QrCode {
  readonly version: number;
  readonly level: QrErrorLevel;
  readonly mask: number;
  readonly modules: QrMatrix;
}

const MIN_VERSION = 1;
const MAX_VERSION = 40;

/** Error correction codewords per block, by level and version (index 0 unused). */
const ECC_CODEWORDS_PER_BLOCK: Readonly<Record<QrErrorLevel, readonly number[]>> = {
  L: [
    -1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30,
    30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  M: [
    -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  Q: [
    -1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30,
    30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  H: [
    -1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
};

/** Error correction blocks, by level and version (index 0 unused). */
const ECC_BLOCKS: Readonly<Record<QrErrorLevel, readonly number[]>> = {
  L: [
    -1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14,
    15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
  ],
  M: [
    -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25,
    26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  Q: [
    -1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34,
    34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  H: [
    -1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37,
    40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
};

/** The two format bits of each level (L=01, M=00, Q=11, H=10). */
const FORMAT_BITS: Readonly<Record<QrErrorLevel, number>> = { L: 1, M: 0, Q: 3, H: 2 };

const PENALTY_N1 = 3;
const PENALTY_N2 = 3;
const PENALTY_N3 = 40;
const PENALTY_N4 = 10;

function bit(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

/** UTF-8 bytes of a string (lone surrogates become U+FFFD, as TextEncoder does). */
export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const char of text) {
    let code = char.codePointAt(0) ?? 0xfffd;
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}

/** Modules left for data and error correction once function patterns are drawn. */
export function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignments = Math.floor(version / 7) + 2;
    result -= (25 * alignments - 10) * alignments - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function eccPerBlock(level: QrErrorLevel, version: number): number {
  return ECC_CODEWORDS_PER_BLOCK[level][version] ?? 0;
}

function eccBlocks(level: QrErrorLevel, version: number): number {
  return ECC_BLOCKS[level][version] ?? 0;
}

/** Data codewords a symbol of this version and level holds. */
export function dataCodewords(version: number, level: QrErrorLevel): number {
  return (
    Math.floor(rawDataModules(version) / 8) -
    eccPerBlock(level, version) * eccBlocks(level, version)
  );
}

/** Bits a byte-mode segment of `length` bytes needs in this version (mode + count + data). */
function byteSegmentBits(version: number, length: number): number {
  return 4 + (version <= 9 ? 8 : 16) + length * 8;
}

/** The smallest version whose data capacity holds the bytes, or null when even version 40 is full. */
export function smallestVersion(byteLength: number, level: QrErrorLevel): number | null {
  for (let version = MIN_VERSION; version <= MAX_VERSION; version += 1) {
    const countLimit = version <= 9 ? 0xff : 0xffff;
    if (
      byteLength <= countLimit &&
      byteSegmentBits(version, byteLength) <= dataCodewords(version, level) * 8
    ) {
      return version;
    }
  }
  return null;
}

class BitBuffer {
  readonly bits: number[] = [];

  append(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i -= 1) this.bits.push((value >>> i) & 1);
  }
}

/** Mode, count, data, terminator and pad codewords for one byte segment. */
function dataCodewordsFor(bytes: readonly number[], version: number, level: QrErrorLevel): number[] {
  const capacityBits = dataCodewords(version, level) * 8;
  const buffer = new BitBuffer();
  buffer.append(0b0100, 4);
  buffer.append(bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) buffer.append(byte, 8);
  buffer.append(0, Math.min(4, capacityBits - buffer.bits.length));
  buffer.append(0, (8 - (buffer.bits.length % 8)) % 8);
  for (let pad = 0xec; buffer.bits.length < capacityBits; pad ^= 0xec ^ 0x11) buffer.append(pad, 8);
  const codewords: number[] = [];
  for (let i = 0; i < buffer.bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (buffer.bits[i + j] ?? 0);
    codewords.push(byte);
  }
  return codewords;
}

/** GF(2^8) multiplication modulo x^8 + x^4 + x^3 + x^2 + 1 (0x11D). */
export function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** Generator polynomial coefficients (highest degree first, leading 1 dropped). */
export function reedSolomonDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = gfMultiply(result[j] ?? 0, root);
      if (j + 1 < degree) result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

/** Error correction codewords: the remainder of data * x^degree divided by the generator. */
export function reedSolomonRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() ?? 0);
    result.push(0);
    divisor.forEach((coefficient, i) => {
      result[i] = (result[i] ?? 0) ^ gfMultiply(coefficient, factor);
    });
  }
  return result;
}

/** Splits data into blocks, appends each block's error correction, and interleaves them. */
function withErrorCorrection(data: readonly number[], version: number, level: QrErrorLevel): number[] {
  const blockCount = eccBlocks(level, version);
  const eccLength = eccPerBlock(level, version);
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const shortBlocks = blockCount - (rawCodewords % blockCount);
  const shortBlockLength = Math.floor(rawCodewords / blockCount);
  const divisor = reedSolomonDivisor(eccLength);
  const blocks: number[][] = [];
  for (let i = 0, offset = 0; i < blockCount; i += 1) {
    const length = shortBlockLength - eccLength + (i < shortBlocks ? 0 : 1);
    const block = data.slice(offset, offset + length);
    offset += length;
    const ecc = reedSolomonRemainder(block, divisor);
    // Short blocks get a placeholder so every block has the same length while interleaving.
    if (i < shortBlocks) block.push(0);
    blocks.push([...block, ...ecc]);
  }
  const result: number[] = [];
  const blockLength = blocks[0]?.length ?? 0;
  for (let i = 0; i < blockLength; i += 1) {
    blocks.forEach((block, j) => {
      if (i !== shortBlockLength - eccLength || j >= shortBlocks) result.push(block[i] ?? 0);
    });
  }
  return result;
}

/** Centre coordinates of the alignment patterns of a version (both axes use the same list). */
export function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const result = [6];
  for (let position = size - 7; result.length < count; position -= step) {
    result.splice(1, 0, position);
  }
  return result;
}

/** 15 format bits (level + mask, BCH(15,5), XOR 0x5412). */
export function formatBits(level: QrErrorLevel, mask: number): number {
  const data = (FORMAT_BITS[level] << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  return ((data << 10) | remainder) ^ 0x5412;
}

/** 18 version bits (version 7 and up, BCH(18,6)). */
export function versionBits(version: number): number {
  let remainder = version;
  for (let i = 0; i < 12; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  return (version << 12) | remainder;
}

class Grid {
  readonly size: number;
  readonly modules: boolean[][];
  readonly reserved: boolean[][];

  constructor(version: number) {
    this.size = version * 4 + 17;
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.reserved = Array.from({ length: this.size }, () =>
      new Array<boolean>(this.size).fill(false),
    );
  }

  /** `x` is the column, `y` the row. */
  setFunction(x: number, y: number, dark: boolean): void {
    const row = this.modules[y];
    const reservedRow = this.reserved[y];
    if (row === undefined || reservedRow === undefined || x < 0 || x >= this.size) return;
    row[x] = dark;
    reservedRow[x] = true;
  }

  isReserved(x: number, y: number): boolean {
    return this.reserved[y]?.[x] ?? true;
  }

  get(x: number, y: number): boolean {
    return this.modules[y]?.[x] ?? false;
  }

  set(x: number, y: number, dark: boolean): void {
    const row = this.modules[y];
    if (row !== undefined) row[x] = dark;
  }
}

function drawFinder(grid: Grid, centerX: number, centerY: number): void {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      const x = centerX + dx;
      const y = centerY + dy;
      if (x >= 0 && x < grid.size && y >= 0 && y < grid.size) {
        grid.setFunction(x, y, distance !== 2 && distance !== 4);
      }
    }
  }
}

function drawAlignment(grid: Grid, centerX: number, centerY: number): void {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      grid.setFunction(centerX + dx, centerY + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
}

function drawFormat(grid: Grid, level: QrErrorLevel, mask: number): void {
  const bits = formatBits(level, mask);
  const size = grid.size;
  for (let i = 0; i <= 5; i += 1) grid.setFunction(8, i, bit(bits, i));
  grid.setFunction(8, 7, bit(bits, 6));
  grid.setFunction(8, 8, bit(bits, 7));
  grid.setFunction(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i += 1) grid.setFunction(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i += 1) grid.setFunction(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i += 1) grid.setFunction(8, size - 15 + i, bit(bits, i));
  // The dark module next to the lower-left finder is always set.
  grid.setFunction(8, size - 8, true);
}

function drawVersion(grid: Grid, version: number): void {
  if (version < 7) return;
  const bits = versionBits(version);
  for (let i = 0; i < 18; i += 1) {
    const dark = bit(bits, i);
    const a = grid.size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    grid.setFunction(a, b, dark);
    grid.setFunction(b, a, dark);
  }
}

function drawFunctionPatterns(grid: Grid, version: number, level: QrErrorLevel): void {
  const size = grid.size;
  for (let i = 0; i < size; i += 1) {
    grid.setFunction(6, i, i % 2 === 0);
    grid.setFunction(i, 6, i % 2 === 0);
  }
  drawFinder(grid, 3, 3);
  drawFinder(grid, size - 4, 3);
  drawFinder(grid, 3, size - 4);
  const positions = alignmentPositions(version);
  const last = positions.length - 1;
  positions.forEach((y, i) => {
    positions.forEach((x, j) => {
      const overlapsFinder =
        (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
      if (!overlapsFinder) drawAlignment(grid, x, y);
    });
  });
  // Reserve the format areas now (any mask); the real bits are drawn once the mask is chosen.
  drawFormat(grid, level, 0);
  drawVersion(grid, version);
}

/** Places codewords in the two-column zigzag from the bottom-right corner, skipping the timing column. */
function placeData(grid: Grid, codewords: readonly number[]): void {
  const size = grid.size;
  const totalBits = codewords.length * 8;
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (!grid.isReserved(x, y) && index < totalBits) {
          grid.set(x, y, bit(codewords[index >>> 3] ?? 0, 7 - (index & 7)));
          index += 1;
        }
      }
    }
  }
}

/** Whether mask pattern `mask` inverts the module at column `x`, row `y`. */
export function maskApplies(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      throw new RangeError(`Mask must be 0-7, got ${mask}`);
  }
}

/** XOR-applies a mask to every data module (applying it twice restores the grid). */
function applyMask(grid: Grid, mask: number): void {
  for (let y = 0; y < grid.size; y += 1) {
    for (let x = 0; x < grid.size; x += 1) {
      if (!grid.isReserved(x, y) && maskApplies(mask, x, y)) grid.set(x, y, !grid.get(x, y));
    }
  }
}

/** Run-length history of the last seven runs, for the finder-like pattern rule (N3). */
class RunHistory {
  private readonly runs = [0, 0, 0, 0, 0, 0, 0];

  constructor(private readonly size: number) {}

  add(length: number): void {
    // The quiet zone counts as light modules before the first run.
    const adjusted = this.runs[0] === 0 ? length + this.size : length;
    this.runs.pop();
    this.runs.unshift(adjusted);
  }

  countPatterns(): number {
    const [r0 = 0, r1 = 0, r2 = 0, r3 = 0, r4 = 0, r5 = 0, r6 = 0] = this.runs;
    const n = r1;
    const core = n > 0 && r2 === n && r3 === n * 3 && r4 === n && r5 === n;
    return (core && r0 >= n * 4 && r6 >= n ? 1 : 0) + (core && r6 >= n * 4 && r0 >= n ? 1 : 0);
  }

  terminate(runDark: boolean, runLength: number): number {
    let length = runLength;
    if (runDark) {
      this.add(length);
      length = 0;
    }
    // The quiet zone after the last run is light.
    this.add(length + this.size);
    return this.countPatterns();
  }
}

function linePenalty(read: (i: number, j: number) => boolean, size: number): number {
  let result = 0;
  for (let i = 0; i < size; i += 1) {
    let runDark = false;
    let runLength = 0;
    const history = new RunHistory(size);
    for (let j = 0; j < size; j += 1) {
      const dark = read(i, j);
      if (dark === runDark) {
        runLength += 1;
        if (runLength === 5) result += PENALTY_N1;
        else if (runLength > 5) result += 1;
      } else {
        history.add(runLength);
        if (!runDark) result += history.countPatterns() * PENALTY_N3;
        runDark = dark;
        runLength = 1;
      }
    }
    result += history.terminate(runDark, runLength) * PENALTY_N3;
  }
  return result;
}

/** The standard's penalty score (rules N1-N4); the lowest-scoring mask is used. */
export function penaltyScore(modules: QrMatrix): number {
  const size = modules.length;
  const at = (x: number, y: number) => modules[y]?.[x] ?? false;
  let result = linePenalty((y, x) => at(x, y), size) + linePenalty((x, y) => at(x, y), size);
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const dark = at(x, y);
      if (dark === at(x + 1, y) && dark === at(x, y + 1) && dark === at(x + 1, y + 1)) {
        result += PENALTY_N2;
      }
    }
  }
  let darkCount = 0;
  for (const row of modules) for (const dark of row) if (dark) darkCount += 1;
  const total = size * size;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  return result + k * PENALTY_N4;
}

export interface EncodeOptions {
  /** Default M: survives a scuffed screen protector and still keeps vouchers at low versions. */
  readonly level?: QrErrorLevel;
  /** Force a mask (tests); by default the lowest-penalty mask wins. */
  readonly mask?: number;
}

/** Encodes text (UTF-8, byte mode) as a QR code. Throws only when the text exceeds version 40. */
export function encodeQr(text: string, options: EncodeOptions = {}): QrCode {
  const level = options.level ?? 'M';
  const bytes = utf8Bytes(text);
  const version = smallestVersion(bytes.length, level);
  if (version === null) throw new RangeError('Text is too long for a QR code');
  const codewords = withErrorCorrection(dataCodewordsFor(bytes, version, level), version, level);
  const grid = new Grid(version);
  drawFunctionPatterns(grid, version, level);
  placeData(grid, codewords);

  let mask = options.mask;
  if (mask === undefined) {
    let best = Number.POSITIVE_INFINITY;
    for (let candidate = 0; candidate < 8; candidate += 1) {
      applyMask(grid, candidate);
      drawFormat(grid, level, candidate);
      const score = penaltyScore(grid.modules);
      if (score < best) {
        best = score;
        mask = candidate;
      }
      applyMask(grid, candidate);
    }
  }
  const chosen = mask ?? 0;
  applyMask(grid, chosen);
  drawFormat(grid, level, chosen);
  return { version, level, mask: chosen, modules: grid.modules };
}
