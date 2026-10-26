import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type BlocklistKind } from './blocklist';
import { PlatformAdminErrors } from './errors';
import { pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import { SUBJECT_ID_MAX_LENGTH, SUBJECT_TYPE_PATTERN, invalid, requireReason } from './validation';

export const RISK_SIGNAL_KINDS = ['claim', 'redemption', 'referral', 'login'] as const;
export type RiskSignalKind = (typeof RISK_SIGNAL_KINDS)[number];

export const RISK_SIGNAL_STATUSES = ['open', 'resolved', 'blocked'] as const;
export type RiskSignalStatus = (typeof RISK_SIGNAL_STATUSES)[number];

export const RISK_RESOLUTIONS = ['resolved', 'blocked'] as const;
export type RiskResolution = (typeof RISK_RESOLUTIONS)[number];

export const RISK_SCORE_MIN = 0;
export const RISK_SCORE_MAX = 100;
export const RISK_SOURCE_PATTERN = /^[a-z][a-z0-9_-]{1,39}$/;
export const RISK_DEDUPE_KEY_MAX = 200;
export const RISK_DETAILS_MAX_KEYS = 50;

export const riskSignalMachine = defineStateMachine<RiskSignalStatus, RiskResolution>({
  open: { resolved: 'resolved', blocked: 'blocked' },
  resolved: {},
  blocked: {},
});

/** A JSON object of explainable risk factors (`{ velocity: 4, newDevice: true }`). */
export type RiskDetails = Readonly<Record<string, unknown>>;

/**
 * Something suspicious another module noticed (flagged claim, suspicious redemption, referral
 * abuse, odd login) waiting for platform triage.
 */
export interface RiskSignal {
  readonly id: string;
  readonly organizationId: OrganizationId | null;
  readonly kind: RiskSignalKind;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly customerId: CustomerId | null;
  readonly score: number;
  readonly details: RiskDetails;
  readonly source: string;
  readonly dedupeKey: string | null;
  readonly status: RiskSignalStatus;
  readonly resolutionNote: string | null;
  readonly resolvedBy: UserId | null;
  readonly resolvedAt: Date | null;
  readonly createdAt: Date;
}

/** What `RiskSignalSink.record` accepts from rewards, engagement and identity flows. */
export interface NewRiskSignal {
  readonly organizationId: OrganizationId | null;
  readonly kind: RiskSignalKind;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly customerId?: CustomerId | null | undefined;
  /** 0..100; rewards routes claims at or above 60 to manual review. */
  readonly score: number;
  readonly details?: RiskDetails | undefined;
  /** The producing module, e.g. `rewards`. */
  readonly source: string;
  /**
   * Makes the sink idempotent per source: a retried handler that records the same key gets the
   * first signal back instead of a duplicate (e.g. `claim:<claimId>`).
   */
  readonly dedupeKey?: string | null | undefined;
}

export interface RiskSignalFilter {
  readonly status?: RiskSignalStatus | undefined;
  readonly kind?: RiskSignalKind | undefined;
  readonly organizationId?: OrganizationId | undefined;
  readonly minScore?: number | undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A signal after validation: every optional field resolved. */
export interface ValidRiskSignal {
  readonly organizationId: OrganizationId | null;
  readonly kind: RiskSignalKind;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly customerId: CustomerId | null;
  readonly score: number;
  readonly details: RiskDetails;
  readonly source: string;
  readonly dedupeKey: string | null;
}

/** Normalises and validates a signal before it is stored (both adapters run this). */
export function validateNewRiskSignal(input: NewRiskSignal): Result<ValidRiskSignal, DomainError> {
  if (!SUBJECT_TYPE_PATTERN.test(input.subjectType)) {
    return err(invalid('subjectType', 'lowercase identifier'));
  }
  const subjectId = input.subjectId.trim();
  if (subjectId.length === 0 || subjectId.length > SUBJECT_ID_MAX_LENGTH) {
    return err(invalid('subjectId', `1-${SUBJECT_ID_MAX_LENGTH} characters`));
  }
  if (
    !Number.isInteger(input.score) ||
    input.score < RISK_SCORE_MIN ||
    input.score > RISK_SCORE_MAX
  ) {
    return err(invalid('score', `an integer ${RISK_SCORE_MIN}-${RISK_SCORE_MAX}`));
  }
  if (!RISK_SOURCE_PATTERN.test(input.source)) return err(invalid('source', 'module identifier'));
  const details = input.details ?? {};
  if (!isPlainObject(details) || Object.keys(details).length > RISK_DETAILS_MAX_KEYS) {
    return err(invalid('details', `an object with at most ${RISK_DETAILS_MAX_KEYS} keys`));
  }
  const dedupeKey = input.dedupeKey?.trim() ?? null;
  if (dedupeKey !== null && (dedupeKey.length === 0 || dedupeKey.length > RISK_DEDUPE_KEY_MAX)) {
    return err(invalid('dedupeKey', `1-${RISK_DEDUPE_KEY_MAX} characters`));
  }
  return ok({
    organizationId: input.organizationId,
    kind: input.kind,
    subjectType: input.subjectType,
    subjectId,
    customerId: input.customerId ?? null,
    score: input.score,
    details,
    source: input.source,
    dedupeKey,
  });
}

/** A blocklist entry to create while resolving a signal as `blocked`. */
export interface BlockRequest {
  readonly kind: BlocklistKind;
  readonly value: string;
  readonly expiresAt: Date | null;
}

export interface RiskResolutionPlan {
  readonly resolved: RiskSignal;
  readonly event: PendingEvent<'RiskSignalResolved'>;
}

/**
 * Triage outcome. `blocked` means the admin blocked the actor behind the signal, so at least one
 * blocklist entry must come with it; the note explains the call for the next reviewer.
 */
export function planResolution(
  signal: RiskSignal,
  resolution: RiskResolution,
  rawNote: string,
  blocks: readonly BlockRequest[],
  by: UserId,
  at: Date,
): Result<RiskResolutionPlan, DomainError> {
  if (signal.status !== 'open') {
    return err(PlatformAdminErrors.RiskSignalResolved({ signalId: signal.id }));
  }
  const next = riskSignalMachine.transition(signal.status, resolution);
  if (!next.ok) return next;
  const note = requireReason(rawNote, 'note');
  if (!note.ok) return note;
  if (resolution === 'blocked' && blocks.length === 0) {
    return err(invalid('block', 'add at least one blocklist entry to block'));
  }
  if (resolution === 'resolved' && blocks.length > 0) {
    return err(invalid('block', 'blocklist entries only come with a block'));
  }
  const resolved: RiskSignal = {
    ...signal,
    status: next.value,
    resolutionNote: note.value,
    resolvedBy: by,
    resolvedAt: at,
  };
  return ok({
    resolved,
    event: pendingEvent('RiskSignalResolved', {
      signalId: signal.id,
      organizationId: signal.organizationId,
      kind: signal.kind,
      subjectType: signal.subjectType,
      subjectId: signal.subjectId,
      customerId: signal.customerId,
      resolution,
      resolvedBy: by,
      resolvedAt: at.toISOString(),
    }),
  });
}
