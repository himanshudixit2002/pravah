import {
  type AsyncResult,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type FileId, type ReportScheduleId } from './ids';
import { type Insight } from './insights';
import { type LocalDate } from './local-date';
import { type PlanPrice } from './platform';
import { type ParsedQuestion } from './questions';
import { type BranchScope, type CustomerRanking, type ProductRanking } from './read-models';
import { type ReportTable } from './report-table';
import { type ReportFormat } from './schedule';
import { type LowStockState } from './stock';

/**
 * Gateways to other contexts (files, notifications, accounting, billing-plans) and to the
 * generators the report center plugs in (renderers, insights). Re-exported by `ports.ts`.
 */
export interface ReportFile {
  readonly organizationId: OrganizationId;
  readonly reportId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly content: string;
}

/** Puts a generated file somewhere it can be downloaded (the files module's private bucket). */
export interface ReportFileStore {
  save(file: ReportFile): AsyncResult<FileId>;
}

/** The notification template a scheduled delivery uses (notifications owns the wording). */
export const REPORT_READY_TEMPLATE = 'report.ready';

export interface ReportDelivery {
  readonly templateKey: typeof REPORT_READY_TEMPLATE;
  readonly organizationId: OrganizationId;
  readonly scheduleId: ReportScheduleId;
  readonly reportId: string;
  readonly reportTitle: string;
  readonly recipients: readonly string[];
  readonly fileId: FileId;
  readonly fileName: string;
  readonly format: ReportFormat;
  readonly rowCount: number;
  readonly generatedAt: Date;
}

/** Sends a finished scheduled report to its recipients (notifications' email channel). */
export interface ReportDeliveryPort {
  deliver(delivery: ReportDelivery): AsyncResult<void>;
}

export interface RenderedReport {
  readonly content: string;
  readonly contentType: string;
  readonly extension: string;
}

/** One export format. CSV is built in; others plug in by registering a renderer. */
export interface ReportRenderer {
  readonly format: ReportFormat;
  render(
    table: ReportTable,
    meta: { readonly title: string; readonly generatedAt: Date },
  ): Result<RenderedReport, DomainError>;
}

/** The cash and bank balance KPI comes from the ledger (accounting), wired by the app. */
export interface CashPositionSource {
  cashAndBankBalance(organizationId: OrganizationId, asOf: LocalDate): AsyncResult<Money | null>;
}

/** Plan prices for MRR (billing-plans owns them). */
export interface PlanPricing {
  priceOf(organizationId: OrganizationId, planCode: string): AsyncResult<PlanPrice | null>;
}

export type InsightAnswer =
  | {
      readonly kind: 'money';
      readonly question: ParsedQuestion;
      readonly metric: 'sales' | 'collections' | 'receivables';
      readonly amount: Money;
    }
  | {
      readonly kind: 'products';
      readonly question: ParsedQuestion;
      readonly products: readonly ProductRanking[];
    }
  | {
      readonly kind: 'customers';
      readonly question: ParsedQuestion;
      readonly customers: readonly CustomerRanking[];
    }
  | {
      readonly kind: 'stock';
      readonly question: ParsedQuestion;
      readonly items: readonly LowStockState[];
    }
  | { readonly kind: 'unsupported'; readonly question: ParsedQuestion };

export interface InsightRequest {
  readonly organizationId: OrganizationId;
  readonly scope: BranchScope;
}

/**
 * Natural-language questions and anomaly alerts. `RuleBasedInsights` answers a fixed set of
 * intents and runs threshold rules over the read models.
 * TODO(later-ai-insights): an LLM-backed adapter (free-form questions, campaign suggestions) behind
 * this same port, falling back to the rule-based answers when the model is unavailable.
 */
export interface InsightsPort {
  /** Alerts for one (complete) day. */
  alerts(request: InsightRequest & { readonly day: LocalDate }): AsyncResult<readonly Insight[]>;
  /** `today` anchors "today", "last month" and the other ranges a question may use. */
  ask(
    request: InsightRequest & { readonly today: LocalDate; readonly question: string },
  ): AsyncResult<InsightAnswer>;
}
