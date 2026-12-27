// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hexToRgbUnit, toPdfSafeText } from './pdf-text';

/** Printable ASCII plus Latin-1, roughly what WinAnsi standard fonts cover. */
const winAnsiLike = new Set<number>([
  ...Array.from({ length: 95 }, (_, index) => 32 + index),
  ...Array.from({ length: 96 }, (_, index) => 160 + index),
  0x2013,
  0x2014,
  0x2022,
]);

describe('toPdfSafeText', () => {
  it('spells the rupee sign out and keeps encodable text', () => {
    expect(toPdfSafeText('Total ₹1,18,000.00 – paid', winAnsiLike)).toBe(
      'Total Rs. 1,18,000.00 – paid',
    );
  });

  it('strips accents it cannot draw and replaces the rest with "?"', () => {
    expect(toPdfSafeText('Ā Verma', winAnsiLike)).toBe('A Verma');
    expect(toPdfSafeText('नमस्ते Asha', winAnsiLike)).toMatch(/^\?+ Asha$/);
  });

  it('normalises exotic spaces and collapses doubled ones', () => {
    expect(toPdfSafeText('26 Oct  2026', winAnsiLike)).toBe('26 Oct 2026');
  });
});

describe('hexToRgbUnit', () => {
  it('parses brand colours and rejects anything else', () => {
    expect(hexToRgbUnit('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(hexToRgbUnit('teal')).toBeNull();
    expect(hexToRgbUnit(null)).toBeNull();
  });
});
