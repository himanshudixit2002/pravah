import { Money, Quantity } from '@pravah/kernel';
import { type MoneyDto, type QuantityDto } from '../contracts/common';
import { type CampaignSummaryDto } from '../contracts/dashboard';
import { type InsightDto } from '../contracts/insights';
import { type KpiCardDto } from '../contracts/kpis';
import { type WidgetLayoutDto } from '../contracts/layouts';
import {
  type ReportCellDto,
  type ReportExportDto,
  type ReportScheduleDto,
  type SavedFilterDto,
} from '../contracts/reports';
import { redemptionRateBasisPoints, roiBasisPoints, type CampaignState } from '../domain/campaigns';
import { type Insight } from '../domain/insights';
import { type KpiCard } from '../domain/kpi';
import { type ReportExport } from '../domain/report-export';
import { type ReportCell, type ReportRow } from '../domain/report-table';
import { type SavedFilter } from '../domain/saved-filter';
import { type ReportSchedule } from '../domain/schedule';
import { type DashboardLayout } from '../domain/widget-layout';

export function moneyDto(amount: bigint, currency: string): MoneyDto {
  return { amount: amount.toString(), currency };
}

export function quantityDto(scaled: bigint, unit: string): QuantityDto {
  return { scaled: scaled.toString(), unit };
}

export function basisPoints(value: bigint | null): string | null {
  return value === null ? null : value.toString();
}

function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

export function toKpiCardDto(card: KpiCard, currency: string): KpiCardDto {
  return {
    key: card.key,
    unit: card.unit,
    currency: card.unit === 'money' ? currency : null,
    value: card.value === null ? null : card.value.toString(),
    previous: card.previous === null ? null : card.previous.toString(),
    deltaBasisPoints: basisPoints(card.deltaBasisPoints),
    direction: card.direction,
    sparkline: card.sparkline.map((point) => point.toString()),
    unavailableReason: card.unavailableReason,
  };
}

export function toCampaignSummaryDto(state: CampaignState): CampaignSummaryDto {
  const currency = state.currency;
  return {
    campaignId: state.campaignId,
    name: state.name,
    status: state.status,
    startsAt: iso(state.startsAt),
    endsAt: iso(state.endsAt),
    issued: state.counters.issued,
    redeemed: state.counters.redeemed,
    redemptionRateBasisPoints: basisPoints(redemptionRateBasisPoints(state)),
    rewardCost: currency === null ? null : moneyDto(state.rewardCost, currency),
    attributedRevenue:
      currency === null ? null : moneyDto(state.derived.attributedRevenue, currency),
    roiBasisPoints: basisPoints(roiBasisPoints(state.derived.attributedRevenue, state.rewardCost)),
  };
}

export function toInsightDto(insight: Insight): InsightDto {
  return {
    kind: insight.kind,
    severity: insight.severity,
    day: insight.day,
    metrics: { ...insight.metrics },
  };
}

export function toLayoutDto(layout: DashboardLayout): WidgetLayoutDto {
  return {
    items: layout.items.map((item) => ({ ...item })),
    version: layout.version,
    isDefault: layout.version === 0,
    updatedAt: iso(layout.updatedAt),
  };
}

export function toSavedFilterDto(filter: SavedFilter): SavedFilterDto {
  return {
    id: filter.id,
    reportId: filter.reportId,
    name: filter.name,
    params: { ...filter.params },
    createdAt: filter.createdAt.toISOString(),
  };
}

export function toScheduleDto(schedule: ReportSchedule): ReportScheduleDto {
  const p = schedule.props;
  return {
    id: p.id,
    reportId: p.reportId,
    name: p.name,
    params: { ...p.params },
    format: p.format,
    cadence: p.timing.cadence,
    hour: p.timing.hour,
    minute: p.timing.minute,
    dayOfWeek: p.timing.dayOfWeek,
    dayOfMonth: p.timing.dayOfMonth,
    timeZone: p.timing.timeZone,
    recipients: [...p.recipients],
    nextRunAt: p.nextRunAt.toISOString(),
    lastRunAt: iso(p.lastRunAt),
    lastStatus: p.lastStatus,
    lastError: p.lastError,
    isActive: p.isActive,
    version: p.version,
  };
}

export function toExportDto(job: ReportExport): ReportExportDto {
  const p = job.props;
  return {
    id: p.id,
    reportId: p.reportId,
    params: { ...p.params },
    format: p.format,
    status: p.status,
    fileId: p.fileId,
    rowCount: p.rowCount,
    error: p.error,
    createdAt: p.createdAt.toISOString(),
    completedAt: iso(p.completedAt),
  };
}

/** JSON-safe cell: money and quantities as objects, bigints as strings, dates as ISO strings. */
export function toCellDto(cell: ReportCell): ReportCellDto {
  if (cell instanceof Money) return moneyDto(cell.amount, cell.currency.code);
  if (cell instanceof Quantity) return quantityDto(cell.scaled, cell.unit);
  if (cell instanceof Date) return cell.toISOString();
  if (typeof cell === 'bigint') return cell.toString();
  return cell;
}

export function toRowDto(row: ReportRow): Record<string, ReportCellDto> {
  return Object.fromEntries(Object.entries(row).map(([key, cell]) => [key, toCellDto(cell)]));
}
