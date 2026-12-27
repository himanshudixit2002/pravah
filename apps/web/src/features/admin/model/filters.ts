import {
  BLOCKLIST_KINDS,
  BUSINESS_STATUSES,
  JOB_NAME_PATTERN,
  JOB_RUN_STATUSES,
  MODERATION_STATUSES,
  MODERATION_SUBJECT_TYPES,
  RISK_SCORE_MAX,
  RISK_SCORE_MIN,
  RISK_SIGNAL_KINDS,
  RISK_SIGNAL_STATUSES,
  VERIFICATION_STATUSES,
  WEBHOOK_STATES,
  type BlocklistKind,
  type BusinessStatus,
  type JobRunStatus,
  type ListBlocklistInput,
  type ListJobRunsInput,
  type ListModerationQueueInput,
  type ListRiskSignalsInput,
  type ListVerificationQueueInput,
  type ListWebhookLogsInput,
  type ModerationStatus,
  type ModerationSubjectType,
  type RiskSignalKind,
  type RiskSignalStatus,
  type SearchBusinessesInput,
  type VerificationStatus,
  type WebhookState,
} from '@pravah/platform-admin';
import { type TableUrlState } from '@/components/data-table/url-state';

/**
 * The admin lists keep their filters in the URL (`?status=suspended&plan=growth`), read with the
 * shell's `readTableState`. These functions turn that untrusted URL state into use-case inputs:
 * unknown values are dropped (the list shows everything rather than failing), so a hand-edited or
 * stale link never breaks the page.
 */
export const ADMIN_PAGE_SIZE = 25;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN_CODE_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;
const BUSINESS_TYPE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;

function oneOf<T extends string>(values: readonly T[], raw: string | undefined): T | undefined {
  return raw !== undefined && (values as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

function matching(pattern: RegExp, raw: string | undefined): string | undefined {
  return raw !== undefined && pattern.test(raw) ? raw : undefined;
}

/** A UUID from the URL (lower-cased), or undefined. */
export function uuidParam(raw: string | null | undefined): string | undefined {
  return raw && UUID_PATTERN.test(raw) ? raw.toLowerCase() : undefined;
}

function page(state: TableUrlState): { limit: number; cursor?: string } {
  return state.cursor ? { limit: ADMIN_PAGE_SIZE, cursor: state.cursor } : { limit: ADMIN_PAGE_SIZE };
}

/** Keys of `?key=value` filters each list owns (for `DataTableShell`'s "clear filters"). */
export const BUSINESS_FILTER_KEYS = ['status', 'plan', 'verified', 'type'] as const;
export const VERIFICATION_FILTER_KEYS = ['status'] as const;
export const MODERATION_FILTER_KEYS = ['status', 'type', 'org'] as const;
export const RISK_FILTER_KEYS = ['status', 'kind', 'minScore', 'org'] as const;
export const BLOCKLIST_FILTER_KEYS = ['kind', 'expired'] as const;
export const JOB_FILTER_KEYS = ['name', 'status'] as const;
export const WEBHOOK_FILTER_KEYS = ['provider', 'event', 'state'] as const;

export type VerifiedFilter = 'yes' | 'no';

export interface BusinessFilters {
  readonly status: BusinessStatus | undefined;
  readonly plan: string | undefined;
  readonly verified: VerifiedFilter | undefined;
  readonly type: string | undefined;
}

export function businessFilters(state: TableUrlState): BusinessFilters {
  return {
    status: oneOf(BUSINESS_STATUSES, state.filters.status),
    plan: matching(PLAN_CODE_PATTERN, state.filters.plan),
    verified: oneOf<VerifiedFilter>(['yes', 'no'], state.filters.verified),
    type: matching(BUSINESS_TYPE_PATTERN, state.filters.type),
  };
}

export function businessSearchInput(state: TableUrlState): SearchBusinessesInput {
  const filters = businessFilters(state);
  const query = state.q.slice(0, 120);
  return {
    ...page(state),
    ...(query ? { query } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.plan ? { planCode: filters.plan } : {}),
    ...(filters.verified ? { verified: filters.verified === 'yes' } : {}),
    ...(filters.type ? { businessType: filters.type } : {}),
  };
}

export type VerificationStatusFilter = VerificationStatus | 'all';

/** The queue opens on pending requests; `?status=all` shows every decision too. */
export function verificationStatusFilter(state: TableUrlState): VerificationStatusFilter {
  return oneOf<VerificationStatusFilter>([...VERIFICATION_STATUSES, 'all'], state.filters.status) ?? 'pending';
}

export function verificationQueueInput(state: TableUrlState): ListVerificationQueueInput {
  return { ...page(state), status: verificationStatusFilter(state) };
}

export interface ModerationFilters {
  readonly status: ModerationStatus;
  readonly subjectType: ModerationSubjectType | undefined;
  readonly organizationId: string | undefined;
}

export function moderationFilters(state: TableUrlState): ModerationFilters {
  return {
    status: oneOf(MODERATION_STATUSES, state.filters.status) ?? 'open',
    subjectType: oneOf(MODERATION_SUBJECT_TYPES, state.filters.type),
    organizationId: uuidParam(state.filters.org),
  };
}

export function moderationQueueInput(state: TableUrlState): ListModerationQueueInput {
  const filters = moderationFilters(state);
  return {
    ...page(state),
    status: filters.status,
    ...(filters.subjectType ? { subjectType: filters.subjectType } : {}),
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
  };
}

export interface RiskFilters {
  readonly status: RiskSignalStatus;
  readonly kind: RiskSignalKind | undefined;
  readonly minScore: number | undefined;
  readonly organizationId: string | undefined;
}

function scoreParam(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d{1,3}$/.test(raw)) return undefined;
  const score = Number(raw);
  return score >= RISK_SCORE_MIN && score <= RISK_SCORE_MAX ? score : undefined;
}

export function riskFilters(state: TableUrlState): RiskFilters {
  return {
    status: oneOf(RISK_SIGNAL_STATUSES, state.filters.status) ?? 'open',
    kind: oneOf(RISK_SIGNAL_KINDS, state.filters.kind),
    minScore: scoreParam(state.filters.minScore),
    organizationId: uuidParam(state.filters.org),
  };
}

export function riskSignalsInput(state: TableUrlState): ListRiskSignalsInput {
  const filters = riskFilters(state);
  return {
    ...page(state),
    status: filters.status,
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.minScore !== undefined ? { minScore: filters.minScore } : {}),
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
  };
}

export interface BlocklistFilters {
  readonly kind: BlocklistKind | undefined;
  readonly includeExpired: boolean;
}

export function blocklistFilters(state: TableUrlState): BlocklistFilters {
  return {
    kind: oneOf(BLOCKLIST_KINDS, state.filters.kind),
    includeExpired: state.filters.expired === '1',
  };
}

export function blocklistInput(state: TableUrlState): ListBlocklistInput {
  const filters = blocklistFilters(state);
  const query = state.q.slice(0, 100);
  return {
    ...page(state),
    includeExpired: filters.includeExpired,
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(query ? { query } : {}),
  };
}

export interface JobFilters {
  readonly name: string | undefined;
  readonly status: JobRunStatus | undefined;
}

export function jobFilters(state: TableUrlState): JobFilters {
  return {
    name: matching(JOB_NAME_PATTERN, state.filters.name),
    status: oneOf(JOB_RUN_STATUSES, state.filters.status),
  };
}

export function jobRunsInput(state: TableUrlState): ListJobRunsInput {
  const filters = jobFilters(state);
  return {
    ...page(state),
    ...(filters.name ? { name: filters.name } : {}),
    ...(filters.status ? { status: filters.status } : {}),
  };
}

export interface WebhookFilters {
  readonly provider: string | undefined;
  readonly eventType: string | undefined;
  readonly state: WebhookState | undefined;
}

function boundedText(raw: string | undefined, max: number): string | undefined {
  const value = raw?.trim();
  return value && value.length <= max ? value : undefined;
}

export function webhookFilters(state: TableUrlState): WebhookFilters {
  return {
    provider: boundedText(state.filters.provider, 40),
    eventType: boundedText(state.filters.event, 100),
    state: oneOf(WEBHOOK_STATES, state.filters.state),
  };
}

export function webhookLogsInput(state: TableUrlState): ListWebhookLogsInput {
  const filters = webhookFilters(state);
  return {
    ...page(state),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...(filters.eventType ? { eventType: filters.eventType } : {}),
    ...(filters.state ? { state: filters.state } : {}),
  };
}
