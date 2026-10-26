import {
  type BranchId,
  type CustomerId,
  type DomainError,
  type OrganizationId,
} from '@pravah/kernel';
import { type AgingSnapshot } from '../../domain/aging';
import { type CampaignState } from '../../domain/campaigns';
import { type ClaimState } from '../../domain/claims';
import {
  addCostMeasures,
  emptyCostMeasures,
  type BillFactState,
  type CostMeasures,
  type ExpenseDelta,
} from '../../domain/costs';
import { type DrawState } from '../../domain/draws';
import { ReportingErrors } from '../../domain/errors';
import { type LocalDate } from '../../domain/local-date';
import {
  addMeasures,
  emptyMeasures,
  type DailySalesDelta,
  type SalesMeasures,
} from '../../domain/measures';
import { type OrderState } from '../../domain/orders';
import { emptyPlatformRow, type PlatformRow } from './platform-row';
import { type ReportExport } from '../../domain/report-export';
import { type SavedFilter } from '../../domain/saved-filter';
import {
  type CustomerSalesDelta,
  type InvoiceFactState,
  type ProductSalesDelta,
  type SalesAdjustmentInput,
} from '../../domain/sales';
import { type ReportSchedule } from '../../domain/schedule';
import { type LowStockState, type StockDelta } from '../../domain/stock';
import { type SubscriptionChange } from '../../domain/platform';
import { type DashboardLayout } from '../../domain/widget-layout';

export interface DailySalesRow {
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly day: LocalDate;
  readonly currency: string;
  readonly measures: SalesMeasures;
}

export interface ProductSalesRow extends ProductSalesDelta {}

export interface CustomerSalesRow extends CustomerSalesDelta {}

export interface ExpenseRow {
  readonly organizationId: OrganizationId;
  readonly day: LocalDate;
  readonly currency: string;
  readonly measures: CostMeasures;
}

/** An adjustment as stored: attributed to its document's branch once that branch is known. */
export interface AdjustmentRow extends SalesAdjustmentInput {
  readonly eventId: string;
  readonly branchId: BranchId | null;
  readonly branchResolved: boolean;
}

/** A customer rewarded by a campaign, with the first time it happened. */
export interface ParticipantRow {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly firstAt: Date;
}

/** A customer holding entries in a draw. */
export interface DrawParticipantRow {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly entries: number;
}

export interface CustomerRow {
  readonly organizationId: OrganizationId;
  readonly customerId: string;
  readonly createdAt: Date;
  readonly createdDay: LocalDate;
}

export interface ScheduleRow {
  readonly schedule: ReportSchedule;
  readonly leaseUntil: Date | null;
}

const NONE = '-';

export function key(...parts: readonly (string | null)[]): string {
  return parts.map((part) => part ?? NONE).join('|');
}

/**
 * The tables of `20261021020500_reporting.sql` as maps. The stores mutate it only after every
 * check passed, so one method call is as atomic as the SQL function it mirrors.
 */
export class InMemoryReportingDatabase {
  readonly applied = new Set<string>();
  readonly dailySales = new Map<string, DailySalesRow>();
  readonly productSales = new Map<string, ProductSalesRow>();
  readonly customerSales = new Map<string, CustomerSalesRow>();
  readonly dailyExpenses = new Map<string, ExpenseRow>();
  readonly invoiceFacts = new Map<string, InvoiceFactState>();
  readonly adjustments = new Map<string, AdjustmentRow>();
  readonly orders = new Map<string, OrderState>();
  readonly billFacts = new Map<string, BillFactState>();
  readonly agingSnapshots = new Map<string, AgingSnapshot>();
  readonly lowStock = new Map<string, LowStockState>();
  readonly stockDeltas = new Map<string, StockDelta>();
  readonly campaigns = new Map<string, CampaignState>();
  /** campaign id → invoice ids its vouchers or coupons were redeemed on. */
  readonly campaignInvoices = new Map<string, Set<string>>();
  readonly campaignParticipants = new Map<string, Map<string, ParticipantRow>>();
  readonly drawParticipants = new Map<string, Map<string, DrawParticipantRow>>();
  readonly claims = new Map<string, ClaimState>();
  readonly draws = new Map<string, DrawState>();
  readonly customers = new Map<string, CustomerRow>();
  readonly platformDays = new Map<LocalDate, PlatformRow>();
  readonly platformOrgDays = new Set<string>();
  readonly subscriptions = new Map<string, SubscriptionChange>();
  /** The materialized monthly view: replaced only by `refresh`, like `mv_kpi_monthly`. */
  monthly = new Map<string, DailySalesRow>();
  readonly layouts = new Map<string, DashboardLayout>();
  readonly filters = new Map<string, SavedFilter>();
  readonly schedules = new Map<string, ScheduleRow>();
  readonly exports = new Map<string, ReportExport>();

  wasApplied(eventId: string, aggregate: string): boolean {
    return this.applied.has(key(eventId, aggregate));
  }

  markApplied(eventId: string, aggregate: string): void {
    this.applied.add(key(eventId, aggregate));
  }

  /** `REPORTING_CURRENCY_MISMATCH` when any delta would add another currency into a row. */
  checkDailyCurrencies(deltas: readonly DailySalesDelta[]): DomainError | null {
    const seen = new Map<string, string>();
    for (const delta of deltas) {
      const k = key(delta.organizationId, delta.branchId, delta.day);
      const currency = seen.get(k) ?? this.dailySales.get(k)?.currency;
      // TODO(later-multi-currency): one row per currency instead of refusing the event.
      if (currency !== undefined && currency !== delta.currency) {
        return ReportingErrors.CurrencyMismatch({
          day: delta.day,
          expected: currency,
          actual: delta.currency,
        });
      }
      seen.set(k, delta.currency);
    }
    return null;
  }

  addDaily(delta: DailySalesDelta, sign: 1 | -1 = 1): void {
    const k = key(delta.organizationId, delta.branchId, delta.day);
    const row = this.dailySales.get(k);
    this.dailySales.set(k, {
      organizationId: delta.organizationId,
      branchId: delta.branchId,
      day: delta.day,
      currency: delta.currency,
      measures: addMeasures(row?.measures ?? emptyMeasures(), delta.measures, sign),
    });
  }

  addProduct(delta: ProductSalesDelta): void {
    const k = key(
      delta.organizationId,
      delta.branchId,
      delta.day,
      delta.productId,
      delta.variantId,
    );
    const row = this.productSales.get(k);
    this.productSales.set(k, {
      ...delta,
      label: delta.revenue > 0n || row === undefined ? delta.label : row.label,
      quantityScaled: (row?.quantityScaled ?? 0n) + delta.quantityScaled,
      revenue: (row?.revenue ?? 0n) + delta.revenue,
    });
  }

  addCustomer(delta: CustomerSalesDelta): void {
    const k = key(delta.organizationId, delta.branchId, delta.day, delta.customerId);
    const row = this.customerSales.get(k);
    this.customerSales.set(k, {
      ...delta,
      revenue: (row?.revenue ?? 0n) + delta.revenue,
      invoiceCount: (row?.invoiceCount ?? 0) + delta.invoiceCount,
    });
  }

  checkExpenseCurrency(delta: ExpenseDelta): DomainError | null {
    const row = this.dailyExpenses.get(key(delta.organizationId, delta.day));
    return row !== undefined && row.currency !== delta.currency
      ? ReportingErrors.CurrencyMismatch({
          day: delta.day,
          expected: row.currency,
          actual: delta.currency,
        })
      : null;
  }

  addExpense(delta: ExpenseDelta): void {
    const k = key(delta.organizationId, delta.day);
    const row = this.dailyExpenses.get(k);
    this.dailyExpenses.set(k, {
      organizationId: delta.organizationId,
      day: delta.day,
      currency: delta.currency,
      measures: addCostMeasures(row?.measures ?? emptyCostMeasures(), delta.measures),
    });
  }

  platformRow(day: LocalDate): PlatformRow {
    return this.platformDays.get(day) ?? emptyPlatformRow(day);
  }

  /** Records that an organization was active on a day; counts it once in `activeOrgs`. */
  recordActivity(day: LocalDate, organizationId: OrganizationId): void {
    const k = key(day, organizationId);
    if (this.platformOrgDays.has(k)) return;
    this.platformOrgDays.add(k);
    const row = this.platformRow(day);
    this.platformDays.set(day, { ...row, activeOrgs: row.activeOrgs + 1 });
  }
}
