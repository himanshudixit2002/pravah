import { groupDigits, parseDecimal, rescale } from '@pravah/kernel';

export type GroupingStyle = 'indian' | 'western';

const INDIAN_LOCALE = /^(en|hi|bn|ta|te|mr|gu|kn|ml|pa|or)-IN$/i;

export function groupingForLocale(locale: string | undefined): GroupingStyle {
  return locale === undefined || INDIAN_LOCALE.test(locale) ? 'indian' : 'western';
}

/** Deterministic number formatting with lakh/crore grouping for Indian locales. */
export function formatNumber(
  value: number,
  options: { locale?: string | undefined; fractionDigits?: number | undefined } = {},
): string {
  if (!Number.isFinite(value)) return '';
  const digits = options.fractionDigits ?? 0;
  const negative = value < 0;
  const fixed = Math.abs(value).toFixed(digits);
  const [intPart = '0', fracPart] = fixed.split('.');
  const grouped = groupDigits(intPart, groupingForLocale(options.locale));
  return `${negative ? '-' : ''}${grouped}${fracPart ? `.${fracPart}` : ''}`;
}

/** Compact Indian notation: 1,20,000 -> "1.2 L", 2,50,00,000 -> "2.5 Cr". */
export function formatCompactIndian(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_00_00_000) return `${sign}${trimFixed(abs / 1_00_00_000)} Cr`;
  if (abs >= 1_00_000) return `${sign}${trimFixed(abs / 1_00_000)} L`;
  if (abs >= 1_000) return `${sign}${trimFixed(abs / 1_000)} K`;
  return `${sign}${trimFixed(abs)}`;
}

function trimFixed(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '');
}

export interface MoneyDraft {
  /** Digits before the decimal point, no grouping. */
  readonly integer: string;
  /** Digits after the decimal point, may be empty. `null` when the user typed no point. */
  readonly fraction: string | null;
}

/** Keeps only what a money field accepts: digits and at most one decimal point. */
export function sanitizeMoneyDraft(raw: string, minorUnits: number): MoneyDraft {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const pointIndex = cleaned.indexOf('.');
  if (pointIndex === -1) {
    return { integer: cleaned.replace(/^0+(?=\d)/, ''), fraction: null };
  }
  const integer = cleaned.slice(0, pointIndex).replace(/^0+(?=\d)/, '');
  const fraction = cleaned
    .slice(pointIndex + 1)
    .replace(/\./g, '')
    .slice(0, minorUnits);
  return { integer, fraction };
}

/** Display string with grouping as the user types: "123456.5" -> "1,23,456.5". */
export function formatMoneyDraft(draft: MoneyDraft, style: GroupingStyle): string {
  const grouped = draft.integer === '' ? '' : groupDigits(draft.integer, style);
  if (draft.fraction === null) return grouped;
  return `${grouped === '' ? '0' : grouped}.${draft.fraction}`;
}

/** Minor units as a string ("12345650") or `null` when the draft is empty. */
export function moneyDraftToMinorUnits(draft: MoneyDraft, minorUnits: number): string | null {
  const major = `${draft.integer === '' ? '0' : draft.integer}${
    draft.fraction ? `.${draft.fraction}` : ''
  }`;
  if (draft.integer === '' && !draft.fraction) return null;
  const parsed = parseDecimal(major);
  if (!parsed) return null;
  return rescale(parsed.unscaled, parsed.scale, minorUnits, 'HALF_UP').toString();
}

/** Minor units ("12345650") -> draft { integer: "123456", fraction: "50" }. */
export function minorUnitsToMoneyDraft(minor: string | null, minorUnits: number): MoneyDraft {
  if (minor === null || !/^-?\d+$/.test(minor)) return { integer: '', fraction: null };
  const abs = minor.replace('-', '').padStart(minorUnits + 1, '0');
  const integer = abs.slice(0, abs.length - minorUnits).replace(/^0+(?=\d)/, '');
  const fraction = minorUnits === 0 ? null : abs.slice(abs.length - minorUnits);
  if (fraction !== null && /^0+$/.test(fraction)) return { integer, fraction: null };
  return { integer, fraction };
}

/**
 * Keeps what a plain number field accepts while typing: digits, one leading minus (when negatives
 * are allowed) and one decimal point followed by at most `precision` digits. Grouping commas and
 * anything else are dropped.
 */
export function sanitizeNumberDraft(
  raw: string,
  precision: number,
  allowNegative: boolean,
): string {
  let draft = '';
  let seenPoint = false;
  for (const char of raw) {
    if (char >= '0' && char <= '9') {
      draft += char;
    } else if (char === '-' && allowNegative && draft === '') {
      draft += char;
    } else if (char === '.' && precision > 0 && !seenPoint) {
      seenPoint = true;
      draft += char;
    }
  }
  if (!seenPoint) return draft;
  const [integer = '', fraction = ''] = draft.split('.');
  return `${integer}.${fraction.slice(0, precision)}`;
}

/** The number a draft spells, or `null` while it is incomplete ("", "-", ".", "-."). */
export function parseNumberDraft(draft: string): number | null {
  if (!/\d/.test(draft)) return null;
  const parsed = Number(draft);
  return Number.isFinite(parsed) ? parsed : null;
}
