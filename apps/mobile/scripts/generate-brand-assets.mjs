/**
 * Generates the app icon, adaptive icon layers, splash mark, notification icon and favicon as PNGs
 * without any image tooling: a tiny RGBA rasteriser draws the brand "P" (a stem plus a bowl with a
 * counter) with 4x4 supersampling, and a minimal PNG encoder (zlib from Node, CRC32 below) writes
 * the files. Colours come from `@pravah/design-tokens` (teal 600 background, white mark).
 *
 *   node scripts/generate-brand-assets.mjs        (run from apps/mobile)
 *
 * Designer artwork can replace the outputs later under the same file names; app.config.ts refers to
 * these paths only.
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'images');
const TEAL = [0x1f, 0x78, 0x6b, 0xff]; // palette.teal[600]
const WHITE = [0xff, 0xff, 0xff, 0xff];
const TRANSPARENT = [0, 0, 0, 0];
const SUPERSAMPLE = 4;

/** Rounded rectangle containment, radius applied to the right-hand corners only. */
function inRightRoundedRect(x, y, left, top, right, bottom, radius) {
  if (x < left || x > right || y < top || y > bottom) return false;
  const cx = right - radius;
  if (x <= cx) return true;
  const cy = y < top + radius ? top + radius : y > bottom - radius ? bottom - radius : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

/** The glyph in unit coordinates (0..1 on both axes): stem, bowl, counter cut out of the bowl. */
function inGlyph(u, v) {
  const stem = u >= 0.08 && u <= 0.36 && v >= 0 && v <= 1;
  const bowl = inRightRoundedRect(u, v, 0.08, 0, 0.92, 0.62, 0.31);
  const counter = inRightRoundedRect(u, v, 0.36, 0.17, 0.7, 0.45, 0.14);
  return stem || (bowl && !counter);
}

/** Paints a square image: `background` everywhere, the glyph in `foreground` inside `glyphBox`. */
function render(size, { background, foreground, glyphScale }) {
  const pixels = Buffer.alloc(size * size * 4);
  const glyphSize = size * glyphScale;
  const origin = (size - glyphSize) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let covered = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const u = (x + (sx + 0.5) / SUPERSAMPLE - origin) / glyphSize;
          const v = (y + (sy + 0.5) / SUPERSAMPLE - origin) / glyphSize;
          if (inGlyph(u, v)) covered += 1;
        }
      }
      const coverage = covered / (SUPERSAMPLE * SUPERSAMPLE);
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const value = background[channel] + (foreground[channel] - background[channel]) * coverage;
        pixels[offset + channel] = Math.round(value);
      }
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Minimal PNG: 8-bit RGBA, no interlace, filter 0 on every scanline. */
function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    rows[y * (size * 4 + 1)] = 0;
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ASSETS = [
  // Store and launcher icon: full-bleed teal with the mark.
  { file: 'icon.png', size: 1024, background: TEAL, foreground: WHITE, glyphScale: 0.56 },
  // Android adaptive icon: the system masks the outer third, so the mark sits in the safe zone.
  {
    file: 'adaptive-icon-foreground.png',
    size: 1024,
    background: TRANSPARENT,
    foreground: WHITE,
    glyphScale: 0.42,
  },
  {
    file: 'adaptive-icon-monochrome.png',
    size: 1024,
    background: TRANSPARENT,
    foreground: WHITE,
    glyphScale: 0.42,
  },
  // Splash mark on the teal splash background (expo-splash-screen sizes it with `imageWidth`).
  {
    file: 'splash-icon.png',
    size: 512,
    background: TRANSPARENT,
    foreground: WHITE,
    glyphScale: 0.8,
  },
  // Android status-bar icon: white on transparent, tinted by the `color` of the notifications plugin.
  {
    file: 'notification-icon.png',
    size: 96,
    background: TRANSPARENT,
    foreground: WHITE,
    glyphScale: 0.72,
  },
  { file: 'favicon.png', size: 48, background: TEAL, foreground: WHITE, glyphScale: 0.6 },
];

mkdirSync(OUT_DIR, { recursive: true });
for (const asset of ASSETS) {
  const pixels = render(asset.size, asset);
  writeFileSync(join(OUT_DIR, asset.file), encodePng(asset.size, pixels));
  process.stdout.write(`wrote assets/images/${asset.file} (${asset.size}x${asset.size})\n`);
}
