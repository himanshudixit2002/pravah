import { type MoneyJson } from '@pravah/kernel';
import { type RatingHistogram } from './types';

/**
 * Small, exact calculations behind price tags and rating bars. Money stays in bigint minor units;
 * percentages are whole numbers rounded down so a badge never overstates a saving.
 */

/** Whole percent saved against the MRP (`20` for ₹800 vs ₹1,000), or `null` when there is none. */
export function percentOff(price: MoneyJson, mrp: MoneyJson | null): number | null {
  if (!mrp || mrp.currency !== price.currency) return null;
  const selling = BigInt(price.amount);
  const list = BigInt(mrp.amount);
  if (list <= 0n || selling >= list || selling < 0n) return null;
  const percent = Number(((list - selling) * 100n) / list);
  return percent >= 1 ? percent : null;
}

/** Whether a struck-through MRP should be shown next to the price. */
export function showsMrp(price: MoneyJson, mrp: MoneyJson | null): mrp is MoneyJson {
  return percentOff(price, mrp) !== null;
}

/** `4.3`: one decimal, as rating badges show it; `null` when nobody has rated yet. */
export function ratingLabel(average: number, count: number): string | null {
  if (count <= 0 || !Number.isFinite(average)) return null;
  return (Math.round(Math.min(5, Math.max(0, average)) * 10) / 10).toFixed(1);
}

/**
 * Bar widths for a star histogram, as whole percents of the total that add up to exactly 100
 * (largest remainder), five stars first as the storefront lists them.
 */
export function histogramPercents(histogram: RatingHistogram): { stars: number; count: number; percent: number }[] {
  const total = histogram.reduce((sum, count) => sum + count, 0);
  const rows = [5, 4, 3, 2, 1].map((stars) => ({ stars, count: histogram[stars - 1] ?? 0 }));
  if (total === 0) return rows.map((row) => ({ ...row, percent: 0 }));
  const exact = rows.map((row) => (row.count * 100) / total);
  const floors = exact.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  const percents = [...floors];
  for (const { index } of order) {
    if (remainder <= 0) break;
    percents[index] = (percents[index] ?? 0) + 1;
    remainder -= 1;
  }
  return rows.map((row, index) => ({ ...row, percent: percents[index] ?? 0 }));
}
