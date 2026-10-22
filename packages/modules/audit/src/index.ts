/**
 * @pravah/audit public API. Other modules import only from this file.
 *
 * Append-only audit log of sensitive actions: who, what, when, before/after values (redacted),
 * the shallow diff, IP or device and the correlation id; platform-level audit including
 * impersonation sessions; CSV export; retention. Modules record through the `AuditTrail` port
 * (or `RecordAuditEntryUseCase`), and the `audit.on<Event>` handlers record the catalog's
 * sensitive events on their behalf.
 */
export const MODULE_NAME = 'audit' as const;

// Domain: entries, values and ports
export {
  ACTOR_TYPES,
  DEVICE_MAX_LENGTH,
  isServiceContext,
  prepareAuditEntry,
  type ActorType,
  type AuditActorOverride,
  type AuditEntry,
  type AuditEntryId,
  type AuditRecordInput,
  type NewAuditEntry,
} from './domain/audit-entry';
export { IP_MAX_LENGTH, isIpAddress, parseIp } from './domain/ip';
export {
  ACTION_MAX_LENGTH,
  ACTION_PATTERN,
  AUDIT_ACTIONS,
  AUDIT_SUBJECT_TYPES,
  FINANCIAL_ACTION_PREFIXES,
  SUBJECT_ID_MAX_LENGTH,
  SUBJECT_TYPE_PATTERN,
  isFinancialAction,
  parseAction,
  parseSubjectId,
  parseSubjectType,
} from './domain/actions';
export {
  FULL_MASK,
  isSensitiveKey,
  maskEmail,
  maskKeepLast4,
  maskPhone,
  redactSensitive,
  sensitiveRuleFor,
  type RedactionRule,
} from './domain/redaction';
export {
  WHOLE_VALUE_KEY,
  changedFields,
  computeShallowDiff,
  type FieldChange,
  type ShallowDiff,
} from './domain/diff';
export {
  deepEqualJson,
  isJsonObject,
  toJsonValue,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
} from './domain/json';
export {
  CsvBuilder,
  escapeCsvField,
  neutralizeFormula,
  parseCsv,
  type CsvField,
} from './domain/csv';
export {
  DEFAULT_FINANCIAL_RETENTION_DAYS,
  DEFAULT_RETENTION_DAYS,
  DEFAULT_RETENTION_POLICY,
  MIN_FINANCIAL_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
  createRetentionPolicy,
  isExpired,
  retainUntil,
  retentionDaysFor,
  type RetentionPolicy,
  type RetentionPolicyOverrides,
} from './domain/retention';
export {
  CONSENT_REFERENCE_MAX_LENGTH,
  DEFAULT_IMPERSONATION_MINUTES,
  IMPERSONATION_STATUSES,
  MAX_IMPERSONATION_MINUTES,
  REASON_MAX_LENGTH,
  canTransition,
  endImpersonationSession,
  impersonationState,
  isImpersonationActive,
  prepareImpersonationSession,
  transition,
  type ImpersonationEvent,
  type ImpersonationSession,
  type ImpersonationSessionId,
  type ImpersonationState,
  type ImpersonationStatus,
  type NewImpersonationSession,
  type StartImpersonationCommand,
} from './domain/impersonation';
export { AuditErrors, auditErrorByCode, type AuditErrorCode } from './domain/errors';
export {
  type AuditEntryQuery,
  type AuditFilter,
  type AuditRetention,
  type AuditScope,
  type AuditTrail,
  type ImpersonationFilter,
  type ImpersonationSessions,
  type PurgeOutcome,
} from './domain/ports';

// Contracts
export { JsonValueSchema } from './contracts/json';
export {
  ActorTypeSchema,
  AuditEntryDtoSchema,
  AuditEntryPageDtoSchema,
  FieldChangeDtoSchema,
  ShallowDiffDtoSchema,
  toAuditEntryDto,
  type AuditEntryDto,
  type AuditEntryPageDto,
} from './contracts/audit-entry';
export {
  AuditFilterInputSchema,
  PlatformAuditFilterInputSchema,
  type AuditFilterInput,
  type PlatformAuditFilter,
  type PlatformAuditFilterInput,
} from './contracts/audit-filter';
export {
  RecordAuditEntryInputSchema,
  type RecordAuditEntryInput,
} from './contracts/record-audit-entry';
export {
  AUDIT_CSV_COLUMNS,
  EXPORT_DEFAULT_MAX_ROWS,
  EXPORT_MAX_ROWS,
  ExportAuditCsvInputSchema,
  ExportAuditCsvOutputSchema,
  type ExportAuditCsvInput,
  type ExportAuditCsvOutput,
} from './contracts/export-audit-csv';
export {
  EndImpersonationSessionInputSchema,
  GetImpersonationSessionInputSchema,
  ImpersonationSessionDtoSchema,
  ImpersonationStateSchema,
  ImpersonationStatusSchema,
  ListImpersonationSessionsInputSchema,
  StartImpersonationSessionInputSchema,
  toImpersonationSessionDto,
  type EndImpersonationSessionInput,
  type GetImpersonationSessionInput,
  type ImpersonationSessionDto,
  type ListImpersonationSessionsInput,
  type StartImpersonationSessionInput,
} from './contracts/impersonation';
export {
  PurgeExpiredAuditEntriesOutputSchema,
  RetentionPolicyInputSchema,
  type PurgeExpiredAuditEntriesOutput,
  type RetentionPolicyInput,
} from './contracts/retention';

// Application: use cases, queries, handlers
export { RecordAuditEntryUseCase } from './application/record-audit-entry';
export { ListAuditEntriesQuery } from './application/list-audit-entries';
export {
  GetAuditEntryInputSchema,
  GetAuditEntryQuery,
  type GetAuditEntryInput,
} from './application/get-audit-entry';
export { ListPlatformAuditQuery } from './application/list-platform-audit';
export { ExportAuditCsvUseCase, auditEntryToCsvRow } from './application/export-audit-csv';
export { PurgeExpiredAuditEntriesUseCase } from './application/purge-expired-audit-entries';
export { StartImpersonationSessionUseCase } from './application/start-impersonation-session';
export { EndImpersonationSessionUseCase } from './application/end-impersonation-session';
export { GetImpersonationSessionQuery } from './application/get-impersonation-session';
export { ListImpersonationSessionsQuery } from './application/list-impersonation-sessions';
export { AUDIT_VIEW_PERMISSION, requireAuditView } from './application/filters';
export {
  SENSITIVE_EVENT_MAPPINGS,
  SENSITIVE_EVENT_NAMES,
  createSensitiveEventHandler,
  createSensitiveEventHandlers,
  mapSensitiveEvent,
  sensitiveEventHandlerName,
  type MappedSensitiveEvent,
  type SensitiveEventHandlerDeps,
  type SensitiveEventMapping,
  type SensitiveEventName,
} from './application/handlers/sensitive-events';

// Infrastructure: adapters, test doubles, contract suites, composition
export {
  InMemoryAuditTrail,
  type InMemoryAuditTrailDeps,
} from './infrastructure/in-memory-audit-trail';
export {
  InMemoryImpersonationSessions,
  type InMemoryImpersonationSessionsDeps,
} from './infrastructure/in-memory-impersonation-sessions';
export {
  AUDIT_PURGE_RPC,
  AUDIT_RECORD_RPC,
  DEFAULT_PURGE_BATCH_SIZE,
  DEFAULT_PURGE_MAX_BATCHES,
  SupabaseAuditTrail,
  type SupabaseAuditTrailOptions,
} from './infrastructure/supabase-audit-trail';
export {
  AUDIT_LIST_RPC,
  SupabaseAuditEntryQuery,
} from './infrastructure/supabase-audit-entry-query';
export {
  IMPERSONATION_END_RPC,
  IMPERSONATION_LIST_RPC,
  IMPERSONATION_START_RPC,
  SupabaseImpersonationSessions,
} from './infrastructure/supabase-impersonation-sessions';
export {
  FakeAuditRpcClient,
  type FakeAuditRpcClientDeps,
} from './infrastructure/fake-audit-rpc-client';
export {
  rpcClientFrom,
  type RpcClient,
  type RpcFailure,
  type RpcResponse,
} from './infrastructure/rpc-client';
export { mapRpcError } from './infrastructure/supabase-errors';
export {
  AuditEntryRowSchema,
  ImpersonationSessionRowSchema,
  auditEntryFromRow,
  impersonationSessionFromRow,
  normalizeInet,
  type AuditEntryRow,
  type ImpersonationSessionRow,
} from './infrastructure/rows';
export {
  decodeKeysetCursor,
  encodeKeysetCursor,
  type KeysetPosition,
} from './infrastructure/keyset-cursor';
export {
  auditTrailContract,
  type AuditStoreUnderTest,
} from './infrastructure/__contracts__/audit-trail.contract';
export {
  impersonationSessionsContract,
  type ImpersonationStoreUnderTest,
} from './infrastructure/__contracts__/impersonation-sessions.contract';
export {
  assembleAuditModule,
  createAuditModule,
  createDemoAudit,
  createInMemoryAudit,
  type AuditAdapters,
  type AuditModule,
  type AuditModuleDeps,
  type InMemoryAuditModule,
  type InMemoryAuditOptions,
} from './infrastructure/module';
