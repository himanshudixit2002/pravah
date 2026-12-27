import { Money } from '@pravah/kernel';
import { p, type ParamSpec, type Params } from './params';
import { type LineFact } from './types';

/** `{ gte?, gt?, lte?, lt? }` over money; at least one bound (see `refineRange`). */
export const MONEY_RANGE: ParamSpec = {
  gte: p.money(true),
  gt: p.money(true),
  lte: p.money(true),
  lt: p.money(true),
};

/** The same bounds over integers (visits, days). */
export function intRange(min: number, max: number): ParamSpec {
  return {
    gte: p.int(min, max, true),
    gt: p.int(min, max, true),
    lte: p.int(min, max, true),
    lt: p.int(min, max, true),
  };
}

interface Bounds {
  readonly gte: bigint | null;
  readonly gt: bigint | null;
  readonly lte: bigint | null;
  readonly lt: bigint | null;
}

function boundsOf(params: Params, kind: 'money' | 'int'): Bounds {
  const read = (name: string): bigint | null => {
    if (kind === 'money') {
      const m = params.money(name, 'INR');
      return m === null ? null : m.amount;
    }
    const n = params.int(name);
    return n === null ? null : BigInt(n);
  };
  return { gte: read('gte'), gt: read('gt'), lte: read('lte'), lt: read('lt') };
}

/** At least one bound, at most one lower and one upper bound, and lower below upper. */
export function refineRange(params: Params, kind: 'money' | 'int'): readonly string[] {
  const b = boundsOf(params, kind);
  const issues: string[] = [];
  if (b.gte === null && b.gt === null && b.lte === null && b.lt === null) {
    issues.push('needs at least one of gte, gt, lte, lt');
  }
  if (b.gte !== null && b.gt !== null) issues.push('use either gte or gt, not both');
  if (b.lte !== null && b.lt !== null) issues.push('use either lte or lt, not both');
  const lower = b.gte ?? b.gt;
  const upper = b.lte ?? b.lt;
  if (lower !== null && upper !== null) {
    const empty = b.gte !== null && b.lte !== null ? lower > upper : lower >= upper;
    if (empty) issues.push('the range is empty: the lower bound must be below the upper bound');
  }
  return issues;
}

/** True when `value` lies inside the bounds. */
export function inRange(value: bigint, params: Params, kind: 'money' | 'int'): boolean {
  const b = boundsOf(params, kind);
  if (b.gte !== null && value < b.gte) return false;
  if (b.gt !== null && value <= b.gt) return false;
  if (b.lte !== null && value > b.lte) return false;
  if (b.lt !== null && value >= b.lt) return false;
  return true;
}

export function formatMinor(minor: bigint, currency: string): string {
  return Money.of(minor, currency).format({ trimZeroFraction: true });
}

/** "at least ₹500 and below ₹2,000" (money) or "at least 3" (int). */
export function describeRange(params: Params, kind: 'money' | 'int', currency = 'INR'): string {
  const b = boundsOf(params, kind);
  const show = (v: bigint) => (kind === 'money' ? formatMinor(v, currency) : v.toString());
  const parts: string[] = [];
  if (b.gte !== null) parts.push(`at least ${show(b.gte)}`);
  if (b.gt !== null) parts.push(`more than ${show(b.gt)}`);
  if (b.lte !== null) parts.push(`at most ${show(b.lte)}`);
  if (b.lt !== null) parts.push(`below ${show(b.lt)}`);
  return parts.join(' and ');
}

/** Range bounds as description params (strings, so bigint money survives JSON). */
export function rangeParams(params: Params): Readonly<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const name of ['gte', 'gt', 'lte', 'lt']) {
    const raw = params.raw()[name];
    out[name] = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : null;
  }
  return out;
}

/** Product/category filter shared by item conditions and discount actions. */
export const ITEM_FILTER: ParamSpec = {
  productIds: p.uuids(1, 200, true),
  categoryIds: p.uuids(1, 200, true),
};

/** Lines matching the product or category lists; every line when neither list is given. */
export function matchingLines(lines: readonly LineFact[], params: Params): readonly LineFact[] {
  const products = new Set(params.texts('productIds'));
  const categories = new Set(params.texts('categoryIds'));
  if (products.size === 0 && categories.size === 0) return lines;
  return lines.filter(
    (l) =>
      (l.productId !== null && products.has(l.productId)) ||
      (l.categoryId !== null && categories.has(l.categoryId)),
  );
}

export function sumLines(lines: readonly LineFact[], currency: string): Money {
  return lines.reduce((acc, l) => acc.add(l.total), Money.zero(currency));
}

export function sumQuantity(lines: readonly LineFact[]): bigint {
  return lines.reduce((acc, l) => acc + l.quantityScaled, 0n);
}

/** Integer minor units of one whole unit of a line: total / quantity, half up. */
export function unitValueMinor(line: LineFact): bigint {
  if (line.quantityScaled <= 0n) return 0n;
  const numerator = line.total.amount * 1000n;
  return (numerator * 2n + line.quantityScaled) / (line.quantityScaled * 2n);
}

export function formatQuantity(scaled: bigint): string {
  const whole = scaled / 1000n;
  const frac = scaled % 1000n;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(3, '0').replace(/0+$/, '')}`;
}
