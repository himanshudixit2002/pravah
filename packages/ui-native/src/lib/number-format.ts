/**
 * Worklet-safe number formatting for animated counters. The kernel's `Money.format` is the source
 * of truth for money; these helpers only exist so a counter can be formatted on the UI thread
 * without crossing to JS every frame.
 */
export type DigitGrouping = 'indian' | 'western';

export function groupDigits(intPart: string, grouping: DigitGrouping): string {
  'worklet';
  if (intPart.length <= 3) return intPart;
  if (grouping === 'western') {
    let out = '';
    for (let i = 0; i < intPart.length; i += 1) {
      const fromEnd = intPart.length - i;
      if (i > 0 && fromEnd % 3 === 0) out += ',';
      out += intPart[i];
    }
    return out;
  }
  const head = intPart.slice(0, -3);
  const tail = intPart.slice(-3);
  let grouped = '';
  for (let i = 0; i < head.length; i += 1) {
    const fromEnd = head.length - i;
    if (i > 0 && fromEnd % 2 === 0) grouped += ',';
    grouped += head[i];
  }
  return `${grouped},${tail}`;
}

export interface CounterFormat {
  readonly fractionDigits?: number;
  readonly grouping?: DigitGrouping;
  readonly prefix?: string;
  readonly suffix?: string;
}

/** "₹1,23,456.50" style output for a plain number. Worklet-safe. */
export function formatCounter(value: number, format: CounterFormat = {}): string {
  'worklet';
  const fractionDigits = format.fractionDigits ?? 0;
  const grouping = format.grouping ?? 'indian';
  const prefix = format.prefix ?? '';
  const suffix = format.suffix ?? '';
  const negative = value < 0;
  const fixed = Math.abs(value).toFixed(fractionDigits);
  const dot = fixed.indexOf('.');
  const intPart = dot === -1 ? fixed : fixed.slice(0, dot);
  const fracPart = dot === -1 ? '' : fixed.slice(dot);
  return `${negative ? '-' : ''}${prefix}${groupDigits(intPart, grouping)}${fracPart}${suffix}`;
}

/** "1.2K", "3.4L", "1.1Cr" for dashboards that need to fit a KPI tile. Indian short scale. */
export function formatCompact(value: number, fractionDigits = 1): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const trim = (n: number) => Number(n.toFixed(fractionDigits)).toString();
  if (abs >= 1e7) return `${sign}${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}${trim(abs / 1e3)}K`;
  return `${sign}${trim(abs)}`;
}
