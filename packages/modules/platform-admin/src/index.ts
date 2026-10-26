/**
 * @pravah/platform-admin public API. Other modules import only from this file.
 *
 * The platform owner's console: business search and detail, the verification queue, plan
 * overrides, suspension, platform admins, global settings, the category taxonomy, moderation,
 * fraud and risk (signals and blocklists), "view as" impersonation, system health, job runs,
 * webhook logs and the admin action log. Ports other modules depend on: `BlocklistLookup` and
 * `RiskSignalSink` (rewards, engagement), `ReportContent` (reviews), `ModerationActionPort`
 * (owners of reportable content) and impersonation token validation (the web app's
 * `buildActorContext`). Contract suites live in the test-only `@pravah/platform-admin/testing`.
 */
export const MODULE_NAME = 'platform-admin' as const;

// Domain
export { PlatformAdminErrors, type PlatformAdminErrorCode } from './domain/errors';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export { pendingEvent, type PendingEvent } from './domain/pending-event';
export {
  ACTION_PATTERN,
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  SUBJECT_TYPE_PATTERN,
  optionalNote,
  requireReason,
} from './domain/validation';
export {
  ACCESS_GRANTING_STATUSES,
  BUSINESS_EVENTS,
  BUSINESS_STATUSES,
  businessStatusMachine,
  grantsMemberAccess,
  planReactivation,
  planSuspension,
  type BusinessEvent,
  type BusinessFilter,
  type BusinessOverview,
  type BusinessStatus,
  type BusinessSummary,
  type StatusChange,
} from './domain/business';
export {
  VERIFICATION_DECISIONS,
  VERIFICATION_STATUSES,
  decideVerification,
  verificationDecisionMachine,
  type VerificationDecision,
  type VerificationOutcome,
  type VerificationQueueFilter,
  type VerificationQueueItem,
  type VerificationStatus,
} from './domain/verification';
export {
  DEFAULT_GLOBAL_SETTINGS,
  PUBLIC_SETTING_FIELDS,
  SETTING_DEFINITIONS,
  SETTING_FIELDS,
  definitionOfField,
  definitionOfKey,
  fixedFeeOf,
  type FeeSettings,
  type GlobalSettings,
  type MaintenanceSettings,
  type SettingChange,
  type SettingDefinition,
  type SettingField,
  type StoredSetting,
} from './domain/settings';
export {
  CATEGORY_ICON_PATTERN,
  CATEGORY_KEY_PATTERN,
  CATEGORY_MAX_DEPTH,
  CATEGORY_NAME_MAX,
  buildCategoryTree,
  flattenCategoryKeys,
  planReorder,
  validateCategoryDraft,
  type CategoryDraft,
  type CategoryNode,
  type PlatformCategory,
} from './domain/category';
export { LAUNCH_TAXONOMY } from './domain/launch-taxonomy';
export {
  MODERATION_ACTIONS,
  MODERATION_OUTCOMES,
  MODERATION_STATUSES,
  MODERATION_SUBJECT_TYPES,
  REPORT_DETAILS_MAX,
  REPORT_REASONS,
  decideCase,
  isReportRateLimited,
  moderationEvents,
  moderationStatusMachine,
  reviewModerationAction,
  validateDecision,
  validateReport,
  type ModerationAction,
  type ModerationCase,
  type ModerationDecision,
  type ModerationFilter,
  type ModerationOutcome,
  type ModerationStatus,
  type ModerationSubjectType,
  type NewReport,
  type ReportReason,
} from './domain/moderation';
export {
  ModerationActionRegistry,
  type ModerationActionHandler,
  type ModerationActionPort,
  type ModerationActionRequest,
  type ModerationDispatch,
} from './domain/moderation-registry';
export {
  RISK_RESOLUTIONS,
  RISK_SCORE_MAX,
  RISK_SCORE_MIN,
  RISK_SIGNAL_KINDS,
  RISK_SIGNAL_STATUSES,
  planResolution,
  riskSignalMachine,
  validateNewRiskSignal,
  type BlockRequest,
  type NewRiskSignal,
  type RiskDetails,
  type RiskResolution,
  type RiskResolutionPlan,
  type RiskSignal,
  type RiskSignalFilter,
  type RiskSignalKind,
  type RiskSignalStatus,
  type ValidRiskSignal,
} from './domain/risk-signal';
export {
  BLOCKLIST_KINDS,
  DEVICE_ID_MAX_LENGTH,
  isBlocklistEntryActive,
  matchBlocklist,
  normalizeBlocklistValue,
  normalizeCandidates,
  parseBlocklistValue,
  validateBlocklistEntry,
  type BlocklistCandidate,
  type BlocklistEntry,
  type BlocklistFilter,
  type BlocklistKind,
  type BlocklistMatch,
  type NewBlocklistEntry,
} from './domain/blocklist';
export { normalizeIpAddress } from './domain/ip-address';
export {
  CONSENT_REFERENCE_MAX,
  IMPERSONATION_MINUTES,
  IMPERSONATION_TOKEN_PATTERN,
  checkTokenUsable,
  grantOf,
  isWellFormedToken,
  validateImpersonatedAction,
  validateImpersonationRequest,
  type ImpersonatedAction,
  type ImpersonationGrant,
  type ImpersonationTokenRecord,
  type IssuedImpersonation,
  type StartImpersonationCommand,
} from './domain/impersonation';
export {
  JOB_NAME_PATTERN,
  JOB_RUN_OUTCOMES,
  JOB_RUN_STATUSES,
  finishJobRun,
  jobRunDurationMs,
  jobRunMachine,
  normalizeJobError,
  validateJobName,
  type JobRun,
  type JobRunCommand,
  type JobRunFilter,
  type JobRunOutcome,
  type JobRunStatus,
} from './domain/job-run';
export {
  DEFAULT_HEALTH_THRESHOLDS,
  HEALTH_CHECK_KEYS,
  HEALTH_LEVELS,
  assessSystemHealth,
  worstLevel,
  type CronHealth,
  type CronRun,
  type HealthCheck,
  type HealthCheckKey,
  type HealthLevel,
  type HealthThresholds,
  type JobHealth,
  type OutboxHealth,
  type QueueHealth,
  type SystemHealthReport,
  type SystemHealthSnapshot,
} from './domain/system-health';
export {
  ADMIN_ACTIONS,
  type AdminActionFilter,
  type AdminActionName,
  type NewAdminAction,
  type PlatformAdminAction,
  type PlatformAdminMember,
} from './domain/admin-action';
export {
  WEBHOOK_STATES,
  webhookState,
  type FailedOutboxEvent,
  type WebhookLog,
  type WebhookLogFilter,
  type WebhookState,
} from './domain/operations';
export * from './domain/ports';

// Contracts
export * from './contracts/common';
export * from './contracts/businesses';
export * from './contracts/verification';
export * from './contracts/platform-admins';
export * from './contracts/settings';
export * from './contracts/categories';
export * from './contracts/moderation';
export * from './contracts/blocklist';
export * from './contracts/risk';
export * from './contracts/impersonation';
export * from './contracts/operations';

// Application
export { type PlatformAdminDeps } from './application/deps';
export { createPlatformAdminModule, type PlatformAdminModule } from './application/module';
export { isServiceContext, requireAdmin, requireServiceContext } from './application/access';
export { SearchBusinessesQuery } from './application/businesses/search-businesses';
export { GetBusinessDetailQuery } from './application/businesses/get-business-detail';
export { SuspendBusinessUseCase } from './application/businesses/suspend-business';
export { ReactivateBusinessUseCase } from './application/businesses/reactivate-business';
export { OverridePlanUseCase } from './application/businesses/override-plan';
export { ListVerificationQueueQuery } from './application/verification/list-verification-queue';
export { GetVerificationRequestQuery } from './application/verification/get-verification-request';
export { DecideVerificationUseCase } from './application/verification/decide-verification';
export { GrantPlatformAdminUseCase } from './application/admins/grant-platform-admin';
export { RevokePlatformAdminUseCase } from './application/admins/revoke-platform-admin';
export { ListPlatformAdminsQuery } from './application/admins/list-platform-admins';
export { GetGlobalSettingsQuery } from './application/settings/get-global-settings';
export { UpdateGlobalSettingsUseCase } from './application/settings/update-global-settings';
export { GetPublicSettingsQuery } from './application/settings/get-public-settings';
export { ListCategoryTaxonomyQuery } from './application/categories/list-category-taxonomy';
export { UpsertCategoryUseCase } from './application/categories/upsert-category';
export { ReorderCategoriesUseCase } from './application/categories/reorder-categories';
export { ReportContentUseCase, type ReportContent } from './application/moderation/report-content';
export { ListModerationQueueQuery } from './application/moderation/list-moderation-queue';
export { ListMyReportsQuery } from './application/moderation/list-my-reports';
export { DecideModerationUseCase } from './application/moderation/decide-moderation';
export { ListRiskSignalsQuery } from './application/risk/list-risk-signals';
export { ResolveRiskSignalUseCase } from './application/risk/resolve-risk-signal';
export { RecordRiskSignalUseCase } from './application/risk/record-risk-signal';
export { AddToBlocklistUseCase } from './application/risk/add-to-blocklist';
export { RemoveFromBlocklistUseCase } from './application/risk/remove-from-blocklist';
export { ListBlocklistQuery } from './application/risk/list-blocklist';
export { CheckBlocklistQuery } from './application/risk/check-blocklist';
export { StartImpersonationUseCase } from './application/impersonation/start-impersonation';
export { EndImpersonationUseCase } from './application/impersonation/end-impersonation';
export { ValidateImpersonationTokenUseCase } from './application/impersonation/validate-impersonation-token';
export { RecordImpersonatedActionUseCase } from './application/impersonation/record-impersonated-action';
export {
  buildImpersonatedActorContext,
  isImpersonatedContext,
  type ImpersonatedAccess,
  type ImpersonatedActorContext,
  type ImpersonatedContextOptions,
} from './application/impersonation/impersonated-context';
export { GetSystemHealthQuery } from './application/operations/get-system-health';
export { ListFailedEventsQuery } from './application/operations/list-failed-events';
export { RetryFailedEventUseCase } from './application/operations/retry-failed-event';
export { ListJobRunsQuery } from './application/operations/list-job-runs';
export { RecordJobRunUseCase } from './application/operations/record-job-run';
export { ListWebhookLogsQuery } from './application/operations/list-webhook-logs';
export { ListAdminActionsQuery } from './application/operations/list-admin-actions';
export {
  FOLD_MERGED_CUSTOMERS_HANDLER,
  foldMergedCustomersHandler,
} from './application/handlers/fold-merged-customers';

// Infrastructure
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  BillingPlansGateway,
  InMemoryBillingGateway,
  planFromSubscription,
  type BillingPlansApi,
} from './infrastructure/gateways/billing-gateway';
export {
  DOCUMENT_URL_TTL_SECONDS,
  FilesDocumentUrlSigner,
  InMemoryDocumentUrlSigner,
  type FilesApi,
} from './infrastructure/gateways/document-url-signer';
export { WebCryptoTokenHasher, utf8Bytes } from './infrastructure/gateways/token-hasher';
export {
  createInMemoryPlatformAdmin,
  type InMemoryPlatformAdmin,
  type InMemoryPlatformAdminOptions,
} from './infrastructure/in-memory-factory';
export {
  createSupabaseBlocklistLookup,
  createSupabaseImpersonationValidator,
  createSupabasePlatformAdmin,
  createSupabasePlatformAdminDeps,
  createSupabaseReportContent,
  createSupabaseRiskSignalSink,
  type SupabasePlatformAdminOptions,
} from './infrastructure/supabase-factory';
export { PlatformAdminTestKit, type SeedBusinessInput } from './infrastructure/test-kit';
export { createPlatformAdminTestBed, type PlatformAdminTestBed } from './infrastructure/test-bed';
