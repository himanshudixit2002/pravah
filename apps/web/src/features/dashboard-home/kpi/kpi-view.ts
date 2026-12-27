import { type KpiCardDto } from '@pravah/reporting';

/**
 * A reporting KPI card as the dashboard renders it. Amounts stay exact (minor-unit strings) until
 * the very last step: the animated counter interpolates a number and formats every frame through
 * the kernel `Money` (money cards) or the Indian digit grouping (count cards).
 */
export type KpiTrend = 'up' | 'down' | 'flat' | 'new';

export interface KpiView {
  readonly key: KpiCardDto['key'];
  readonly unit: KpiCardDto['unit'];
  readonly currency: string;
  /** Minor units (money) or a count; `null` when the card is unavailable. */
  readonly value: number | null;
  /** Signed percentage with one decimal ("12.5"), `null` without a comparable previous value. */
  readonly deltaPercent: number | null;
  readonly trend: KpiTrend | null;
  /** Lower is better (expenses, payables): a rise is shown as bad news. */
  readonly invert: boolean;
  readonly sparkline: readonly number[];
  readonly unavailableReason: KpiCardDto['unavailableReason'];
}

const LOWER_IS_BETTER: ReadonlySet<KpiCardDto['key']> = new Set(['expenses', 'payables']);

/** Basis points as a percentage with one decimal: "1250" → 12.5, "-333" → -3.3. */
export function basisPointsToPercent(basisPoints: string): number {
  return Math.round(Number(basisPoints) / 10) / 10;
}

export function toKpiView(card: KpiCardDto, fallbackCurrency: string): KpiView {
  return {
    key: card.key,
    unit: card.unit,
    currency: card.currency ?? fallbackCurrency,
    value: card.value === null ? null : Number(card.value),
    deltaPercent: card.deltaBasisPoints === null ? null : basisPointsToPercent(card.deltaBasisPoints),
    trend: card.direction,
    invert: LOWER_IS_BETTER.has(card.key),
    sparkline: card.sparkline.map(Number),
    unavailableReason: card.unavailableReason,
  };
}
