import { addDays, type LocalDate, type PlatformAnalyticsDto } from '@pravah/reporting';
import { formatDate } from '@/i18n/format';

/**
 * The admin overview's period picker and the shapes its charts plot. Money stays in minor units
 * (strings) everywhere except the chart series, where values become whole rupees for the axis
 * only; every number a person reads is formatted from the minor units.
 */
export const ANALYTICS_RANGES = ['7d', '30d', '90d', '365d'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const DEFAULT_ANALYTICS_RANGE: AnalyticsRange = '30d';

const RANGE_DAYS: Record<AnalyticsRange, number> = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 };

export function analyticsRange(raw: string | null | undefined): AnalyticsRange {
  return (ANALYTICS_RANGES as readonly string[]).includes(raw ?? '')
    ? (raw as AnalyticsRange)
    : DEFAULT_ANALYTICS_RANGE;
}

/** The days of a range ending today (inclusive), in the platform's reporting calendar. */
export function rangeDates(
  range: AnalyticsRange,
  today: LocalDate,
): { readonly from: LocalDate; readonly to: LocalDate } {
  return { from: addDays(today, -(RANGE_DAYS[range] - 1)), to: today };
}

/** A reporting day (`2026-10-26`, India time) as a short date in the given language. */
export function localDateLabel(day: string, locale: string): string {
  return formatDate(`${day}T00:00:00+05:30`, { locale });
}

/** Whole rupees (truncated) of a minor-unit amount, for chart axes only. */
export function chartRupees(minor: string): number {
  return Number(BigInt(minor) / 100n);
}

export interface GrowthPoint {
  readonly [key: string]: string | number;
  readonly day: string;
  readonly signups: number;
  readonly newOrgs: number;
}

export interface MoneyPoint {
  readonly [key: string]: string | number;
  readonly day: string;
  readonly gmv: number;
  readonly mrr: number;
}

export interface CampaignPoint {
  readonly [key: string]: string | number;
  readonly day: string;
  readonly vouchersIssued: number;
  readonly vouchersRedeemed: number;
  readonly campaignsActive: number;
}

export interface AnalyticsSeries {
  readonly growth: readonly GrowthPoint[];
  readonly money: readonly MoneyPoint[];
  readonly campaigns: readonly CampaignPoint[];
}

/** Every chart's data in one pass over the days (already zero-filled by reporting). */
export function analyticsSeries(analytics: PlatformAnalyticsDto): AnalyticsSeries {
  return {
    growth: analytics.days.map((d) => ({ day: d.day, signups: d.signups, newOrgs: d.newOrgs })),
    money: analytics.days.map((d) => ({
      day: d.day,
      gmv: chartRupees(d.gmv),
      mrr: chartRupees(d.mrr),
    })),
    campaigns: analytics.days.map((d) => ({
      day: d.day,
      vouchersIssued: d.vouchersIssued,
      vouchersRedeemed: d.vouchersRedeemed,
      campaignsActive: d.campaignsActive,
    })),
  };
}

/** Campaigns switched on during the range (the volume card's headline number). */
export function campaignsActivated(analytics: PlatformAnalyticsDto): number {
  return analytics.days.reduce((sum, d) => sum + d.campaignsActivated, 0);
}

/** True when nothing at all happened in the range: the page explains instead of drawing flat lines. */
export function isQuietPeriod(analytics: PlatformAnalyticsDto): boolean {
  const t = analytics.totals;
  return (
    t.signups === 0 &&
    t.newOrgs === 0 &&
    t.invoices === 0 &&
    t.vouchersIssued === 0 &&
    t.vouchersRedeemed === 0 &&
    analytics.activeOrganizations === 0 &&
    BigInt(analytics.currentMrr.amount) === 0n
  );
}
