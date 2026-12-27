/**
 * The PDFs use pdf-lib's standard fonts (Helvetica), which encode text as WinAnsi (Windows-1252).
 * Embedding a Unicode TTF needs `@pdf-lib/fontkit`, which is not a dependency, so text is made
 * encodable here: the rupee sign becomes "Rs.", typographic characters outside WinAnsi get ASCII
 * stand-ins, accents are stripped, and anything else (Devanagari, emoji) becomes "?".
 */
const REPLACEMENTS: Readonly<Record<string, string>> = {
  '₹': 'Rs. ',
  '−': '-', // minus sign
  '‑': '-', // non-breaking hyphen
  '‐': '-',
  ' ': ' ', // no-break space
  ' ': ' ', // narrow no-break space (Intl uses it in some locales)
  ' ': ' ',
  ' ': ' ',
  '​': '',
  '≈': '~',
  '≤': '<=',
  '≥': '>=',
  '→': '->',
  '✓': 'v',
};

/** Code points the WinAnsi-encoded standard fonts can draw (from `PDFFont.getCharacterSet()`). */
export type CharacterSet = ReadonlySet<number>;

export function toPdfSafeText(text: string, supported: CharacterSet): string {
  let result = '';
  for (const char of text) {
    const replacement = REPLACEMENTS[char];
    if (replacement !== undefined) {
      result += replacement;
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (supported.has(code) || char === '\n') {
      result += char;
      continue;
    }
    const stripped = char.normalize('NFKD').replace(/\p{M}/gu, '');
    result +=
      [...stripped].every((c) => supported.has(c.codePointAt(0) ?? 0)) && stripped ? stripped : '?';
  }
  return result.replace(/ {2,}/g, ' ');
}

export function hexToRgbUnit(
  hex: string | null | undefined,
): readonly [number, number, number] | null {
  if (!hex) return null;
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1] ?? '', 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
