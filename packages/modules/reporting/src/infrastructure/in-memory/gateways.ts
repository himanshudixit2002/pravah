import {
  Money,
  defineError,
  err,
  ok,
  type AsyncResult,
  type IdGenerator,
  type OrganizationId,
} from '@pravah/kernel';
import { type FileId } from '../../domain/ids';
import { type LocalDate } from '../../domain/local-date';
import { type BillingCycle, type PlanPrice } from '../../domain/platform';
import {
  type CashPositionSource,
  type PlanPricing,
  type ReportDelivery,
  type ReportDeliveryPort,
  type ReportFile,
  type ReportFileStore,
} from '../../domain/ports';

export interface StoredReportFile extends ReportFile {
  readonly fileId: FileId;
}

/** Keeps generated files in memory; production stores them through the files module. */
export class InMemoryReportFileStore implements ReportFileStore {
  private readonly files = new Map<FileId, StoredReportFile>();

  constructor(private readonly ids: IdGenerator) {}

  save(file: ReportFile): AsyncResult<FileId> {
    const fileId = this.ids.next<'FileId'>();
    this.files.set(fileId, { ...file, fileId });
    return Promise.resolve(ok(fileId));
  }

  get(fileId: FileId): StoredReportFile | undefined {
    return this.files.get(fileId);
  }

  all(): readonly StoredReportFile[] {
    return [...this.files.values()];
  }
}

export const DeliveryRefused = defineError(
  'REPORT_DELIVERY_REFUSED',
  'The mock refused this delivery',
);

/**
 * Records deliveries instead of emailing them; the app wires notifications' email channel in
 * production. `refuse(recipient)` makes deliveries to that address fail, for failure tests.
 */
export class MockReportDelivery implements ReportDeliveryPort {
  readonly sent: ReportDelivery[] = [];
  private readonly refused = new Set<string>();

  refuse(recipient: string): void {
    this.refused.add(recipient.toLowerCase());
  }

  deliver(delivery: ReportDelivery): AsyncResult<void> {
    if (delivery.recipients.some((r) => this.refused.has(r))) {
      return Promise.resolve(err(DeliveryRefused({ scheduleId: delivery.scheduleId })));
    }
    this.sent.push(delivery);
    return Promise.resolve(ok());
  }
}

interface PlanPrices {
  readonly month: bigint;
  readonly year: bigint;
  readonly currency: string;
}

/** The default plans of the specification (billing-plans seeds the same rows). */
export const DEFAULT_PLAN_PRICES: Readonly<Record<string, PlanPrices>> = {
  starter: { month: 0n, year: 0n, currency: 'INR' },
  growth: { month: 99_900n, year: 999_000n, currency: 'INR' },
  pro: { month: 299_900n, year: 2_999_000n, currency: 'INR' },
};

/**
 * Plan prices from a table in memory, monthly unless an organization is set to yearly billing.
 * Production reads `plans` and `subscriptions` through `reporting_plan_price`.
 */
export class StaticPlanPricing implements PlanPricing {
  private readonly cycles = new Map<string, BillingCycle>();

  constructor(
    private readonly prices: Readonly<Record<string, PlanPrices>> = DEFAULT_PLAN_PRICES,
  ) {}

  setCycle(organizationId: OrganizationId, cycle: BillingCycle): void {
    this.cycles.set(organizationId, cycle);
  }

  priceOf(organizationId: OrganizationId, planCode: string): AsyncResult<PlanPrice | null> {
    const prices = this.prices[planCode];
    if (prices === undefined) return Promise.resolve(ok(null));
    const cycle = this.cycles.get(organizationId) ?? 'month';
    const amount = Money.of(cycle === 'month' ? prices.month : prices.year, prices.currency);
    return Promise.resolve(ok({ planCode, cycle, amount }));
  }
}

/**
 * Cash and bank balances set by tests and demos; production adapts accounting's ledger balances.
 * Returns the latest balance on or before the asked day.
 */
export class InMemoryCashPosition implements CashPositionSource {
  private readonly balances = new Map<string, Map<LocalDate, Money>>();

  set(organizationId: OrganizationId, day: LocalDate, balance: Money): void {
    const byDay = this.balances.get(organizationId) ?? new Map<LocalDate, Money>();
    byDay.set(day, balance);
    this.balances.set(organizationId, byDay);
  }

  cashAndBankBalance(organizationId: OrganizationId, asOf: LocalDate): AsyncResult<Money | null> {
    let best: { day: LocalDate; balance: Money } | null = null;
    for (const [day, balance] of this.balances.get(organizationId) ?? []) {
      if (day <= asOf && (best === null || day > best.day)) best = { day, balance };
    }
    return Promise.resolve(ok(best?.balance ?? null));
  }
}
