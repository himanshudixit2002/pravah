import {
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import {
  type ActorType,
  type AuditEntry,
  type AuditEntryId,
  type AuditRecordInput,
} from './audit-entry';
import {
  type ImpersonationSession,
  type ImpersonationSessionId,
  type NewImpersonationSession,
} from './impersonation';
import { type RetentionPolicy } from './retention';

/**
 * The write side. Every module records sensitive actions through this port from its use cases:
 * `trail.record({ action: 'invoice.voided', subjectType: 'invoice', subjectId, before, after }, ctx)`.
 */
export interface AuditTrail {
  record(input: AuditRecordInput, ctx: ActorContext): AsyncResult<AuditEntry>;
}

/**
 * `organization`: one tenant's entries. `platform`: entries without an organization (admin
 * actions). `all`: everything, for platform admins.
 */
export type AuditScope = 'organization' | 'platform' | 'all';

export interface AuditFilter {
  readonly scope: AuditScope;
  readonly organizationId: OrganizationId | null;
  readonly actorId?: UserId | undefined;
  readonly actorType?: ActorType | undefined;
  readonly action?: string | undefined;
  /** Matches actions that start with this text, e.g. `invoice.` */
  readonly actionPrefix?: string | undefined;
  readonly subjectType?: string | undefined;
  readonly subjectId?: string | undefined;
  readonly correlationId?: string | undefined;
  /** Inclusive lower bound on `occurredAt`. */
  readonly from?: Date | undefined;
  /** Exclusive upper bound on `occurredAt`. */
  readonly to?: Date | undefined;
}

/** The read side: newest first, keyset-paginated on (occurredAt, id). */
export interface AuditEntryQuery {
  list(filter: AuditFilter, page: PageRequest): AsyncResult<Page<AuditEntry>>;
  findById(
    id: AuditEntryId,
    filter: Pick<AuditFilter, 'scope' | 'organizationId'>,
  ): AsyncResult<AuditEntry | null>;
}

export interface PurgeOutcome {
  readonly deleted: number;
}

/** Retention enforcement. The store decides what "now" is; callers cannot backdate a purge. */
export interface AuditRetention {
  purgeExpired(policy: RetentionPolicy): AsyncResult<PurgeOutcome>;
}

export interface ImpersonationFilter {
  readonly organizationId?: OrganizationId | undefined;
  readonly adminUserId?: UserId | undefined;
  readonly targetUserId?: UserId | undefined;
  readonly activeOnly?: boolean | undefined;
}

/**
 * Impersonation sessions and their audit entries are written together (one SQL function, one
 * transaction), which is why the repository takes the actor context rather than a bare row.
 */
export interface ImpersonationSessions {
  start(session: NewImpersonationSession, ctx: ActorContext): AsyncResult<ImpersonationSession>;
  end(id: ImpersonationSessionId, ctx: ActorContext): AsyncResult<ImpersonationSession>;
  findById(
    id: ImpersonationSessionId,
    filter: ImpersonationFilter,
  ): AsyncResult<ImpersonationSession | null>;
  list(filter: ImpersonationFilter, page: PageRequest): AsyncResult<Page<ImpersonationSession>>;
}
