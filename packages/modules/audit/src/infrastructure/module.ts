import { type AnyEventHandler } from '@pravah/events';
import {
  CryptoIdGenerator,
  FixedClock,
  SequentialIdGenerator,
  systemClock,
  type Clock,
  type IdGenerator,
} from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { EndImpersonationSessionUseCase } from '../application/end-impersonation-session';
import { ExportAuditCsvUseCase } from '../application/export-audit-csv';
import { GetAuditEntryQuery } from '../application/get-audit-entry';
import { GetImpersonationSessionQuery } from '../application/get-impersonation-session';
import { createSensitiveEventHandlers } from '../application/handlers/sensitive-events';
import { ListAuditEntriesQuery } from '../application/list-audit-entries';
import { ListImpersonationSessionsQuery } from '../application/list-impersonation-sessions';
import { ListPlatformAuditQuery } from '../application/list-platform-audit';
import { PurgeExpiredAuditEntriesUseCase } from '../application/purge-expired-audit-entries';
import { RecordAuditEntryUseCase } from '../application/record-audit-entry';
import { StartImpersonationSessionUseCase } from '../application/start-impersonation-session';
import {
  type AuditEntryQuery,
  type AuditRetention,
  type AuditTrail,
  type ImpersonationSessions,
} from '../domain/ports';
import { InMemoryAuditTrail } from './in-memory-audit-trail';
import { InMemoryImpersonationSessions } from './in-memory-impersonation-sessions';
import { rpcClientFrom, type RpcClient } from './rpc-client';
import { SupabaseAuditEntryQuery } from './supabase-audit-entry-query';
import { SupabaseAuditTrail, type SupabaseAuditTrailOptions } from './supabase-audit-trail';
import { SupabaseImpersonationSessions } from './supabase-impersonation-sessions';

/** Everything the composition root wires into server actions, edge functions and the worker. */
export interface AuditModule {
  readonly trail: AuditTrail;
  readonly query: AuditEntryQuery;
  readonly retention: AuditRetention;
  readonly sessions: ImpersonationSessions;
  readonly recordAuditEntry: RecordAuditEntryUseCase;
  readonly listAuditEntries: ListAuditEntriesQuery;
  readonly getAuditEntry: GetAuditEntryQuery;
  readonly listPlatformAudit: ListPlatformAuditQuery;
  readonly exportAuditCsv: ExportAuditCsvUseCase;
  readonly purgeExpiredAuditEntries: PurgeExpiredAuditEntriesUseCase;
  readonly startImpersonationSession: StartImpersonationSessionUseCase;
  readonly endImpersonationSession: EndImpersonationSessionUseCase;
  readonly getImpersonationSession: GetImpersonationSessionQuery;
  readonly listImpersonationSessions: ListImpersonationSessionsQuery;
  /** `audit.on<Event>` handlers for the catalog's sensitive events; register them with the dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
}

export interface AuditAdapters {
  readonly trail: AuditTrail;
  readonly query: AuditEntryQuery;
  readonly retention: AuditRetention;
  readonly sessions: ImpersonationSessions;
  readonly clock: Clock;
}

/** Wires use cases and handlers around any set of adapters. */
export function assembleAuditModule(adapters: AuditAdapters): AuditModule {
  const { trail, query, retention, sessions, clock } = adapters;
  return {
    trail,
    query,
    retention,
    sessions,
    recordAuditEntry: new RecordAuditEntryUseCase(trail),
    listAuditEntries: new ListAuditEntriesQuery(query),
    getAuditEntry: new GetAuditEntryQuery(query),
    listPlatformAudit: new ListPlatformAuditQuery(query),
    exportAuditCsv: new ExportAuditCsvUseCase(query, trail),
    purgeExpiredAuditEntries: new PurgeExpiredAuditEntriesUseCase(retention),
    startImpersonationSession: new StartImpersonationSessionUseCase(sessions),
    endImpersonationSession: new EndImpersonationSessionUseCase(sessions),
    getImpersonationSession: new GetImpersonationSessionQuery(sessions),
    listImpersonationSessions: new ListImpersonationSessionsQuery(sessions),
    handlers: createSensitiveEventHandlers({ trail, clock }),
  };
}

export type AuditModuleDeps = {
  readonly clock?: Clock | undefined;
  /** Batching of the retention purge (worker only); defaults suit a nightly run. */
  readonly purge?: SupabaseAuditTrailOptions | undefined;
} & ({ readonly supabase: SupabaseClient } | { readonly rpc: RpcClient });

/**
 * Production wiring. Pass the request-scoped client for server actions (RLS and membership apply)
 * or the service-role client for workers (actor overrides are honoured, and only it may purge).
 */
export function createAuditModule(deps: AuditModuleDeps): AuditModule {
  const rpc = 'rpc' in deps ? deps.rpc : rpcClientFrom(deps.supabase);
  const trail = new SupabaseAuditTrail(rpc, deps.purge);
  return assembleAuditModule({
    trail,
    query: new SupabaseAuditEntryQuery(rpc),
    retention: trail,
    sessions: new SupabaseImpersonationSessions(rpc),
    clock: deps.clock ?? systemClock,
  });
}

export interface InMemoryAuditModule extends AuditModule {
  readonly trail: InMemoryAuditTrail;
  readonly sessions: InMemoryImpersonationSessions;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

export interface InMemoryAuditOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
}

/**
 * Deterministic wiring for tests, demos and other modules' tests: a `FixedClock` and sequential
 * ids unless told otherwise. Pass `{ clock: systemClock, ids: new CryptoIdGenerator() }` for demos.
 */
export function createInMemoryAudit(options: InMemoryAuditOptions = {}): InMemoryAuditModule {
  const clock = options.clock ?? new FixedClock();
  const ids = options.ids ?? new SequentialIdGenerator();
  const trail = new InMemoryAuditTrail({ clock, ids });
  const sessions = new InMemoryImpersonationSessions({ clock, ids, trail });
  return {
    ...assembleAuditModule({ trail, query: trail, retention: trail, sessions, clock }),
    trail,
    sessions,
    clock,
    ids,
  };
}

/** Convenience for demo seeds that want real ids and the wall clock. */
export function createDemoAudit(): InMemoryAuditModule {
  return createInMemoryAudit({ clock: systemClock, ids: new CryptoIdGenerator() });
}
