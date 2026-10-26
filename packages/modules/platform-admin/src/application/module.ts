import { type AnyEventHandler } from '@pravah/events';
import { type ModerationActionPort } from '../domain/moderation-registry';
import { type BlocklistLookup, type RiskSignalSink } from '../domain/ports';
import { GrantPlatformAdminUseCase } from './admins/grant-platform-admin';
import { ListPlatformAdminsQuery } from './admins/list-platform-admins';
import { RevokePlatformAdminUseCase } from './admins/revoke-platform-admin';
import { GetBusinessDetailQuery } from './businesses/get-business-detail';
import { OverridePlanUseCase } from './businesses/override-plan';
import { ReactivateBusinessUseCase } from './businesses/reactivate-business';
import { SearchBusinessesQuery } from './businesses/search-businesses';
import { SuspendBusinessUseCase } from './businesses/suspend-business';
import { ListCategoryTaxonomyQuery } from './categories/list-category-taxonomy';
import { ReorderCategoriesUseCase } from './categories/reorder-categories';
import { UpsertCategoryUseCase } from './categories/upsert-category';
import { type PlatformAdminDeps } from './deps';
import { foldMergedCustomersHandler } from './handlers/fold-merged-customers';
import { EndImpersonationUseCase } from './impersonation/end-impersonation';
import { RecordImpersonatedActionUseCase } from './impersonation/record-impersonated-action';
import { StartImpersonationUseCase } from './impersonation/start-impersonation';
import { ValidateImpersonationTokenUseCase } from './impersonation/validate-impersonation-token';
import { DecideModerationUseCase } from './moderation/decide-moderation';
import { ListModerationQueueQuery } from './moderation/list-moderation-queue';
import { ListMyReportsQuery } from './moderation/list-my-reports';
import { ReportContentUseCase, type ReportContent } from './moderation/report-content';
import { GetSystemHealthQuery } from './operations/get-system-health';
import { ListAdminActionsQuery } from './operations/list-admin-actions';
import { ListFailedEventsQuery } from './operations/list-failed-events';
import { ListJobRunsQuery } from './operations/list-job-runs';
import { ListWebhookLogsQuery } from './operations/list-webhook-logs';
import { RecordJobRunUseCase } from './operations/record-job-run';
import { RetryFailedEventUseCase } from './operations/retry-failed-event';
import { AddToBlocklistUseCase } from './risk/add-to-blocklist';
import { CheckBlocklistQuery } from './risk/check-blocklist';
import { ListBlocklistQuery } from './risk/list-blocklist';
import { ListRiskSignalsQuery } from './risk/list-risk-signals';
import { RecordRiskSignalUseCase } from './risk/record-risk-signal';
import { RemoveFromBlocklistUseCase } from './risk/remove-from-blocklist';
import { ResolveRiskSignalUseCase } from './risk/resolve-risk-signal';
import { GetPublicSettingsQuery } from './settings/get-public-settings';
import { GetGlobalSettingsQuery } from './settings/get-global-settings';
import { UpdateGlobalSettingsUseCase } from './settings/update-global-settings';
import { DecideVerificationUseCase } from './verification/decide-verification';
import { GetVerificationRequestQuery } from './verification/get-verification-request';
import { ListVerificationQueueQuery } from './verification/list-verification-queue';

/** Every use case, query, handler and port of the context, wired to one set of dependencies. */
export interface PlatformAdminModule {
  readonly useCases: {
    readonly decideVerification: DecideVerificationUseCase;
    readonly overridePlan: OverridePlanUseCase;
    readonly suspendBusiness: SuspendBusinessUseCase;
    readonly reactivateBusiness: ReactivateBusinessUseCase;
    readonly grantPlatformAdmin: GrantPlatformAdminUseCase;
    readonly revokePlatformAdmin: RevokePlatformAdminUseCase;
    readonly updateGlobalSettings: UpdateGlobalSettingsUseCase;
    readonly upsertCategory: UpsertCategoryUseCase;
    readonly reorderCategories: ReorderCategoriesUseCase;
    readonly reportContent: ReportContentUseCase;
    readonly decideModeration: DecideModerationUseCase;
    readonly resolveRiskSignal: ResolveRiskSignalUseCase;
    readonly recordRiskSignal: RecordRiskSignalUseCase;
    readonly addToBlocklist: AddToBlocklistUseCase;
    readonly removeFromBlocklist: RemoveFromBlocklistUseCase;
    readonly startImpersonation: StartImpersonationUseCase;
    readonly endImpersonation: EndImpersonationUseCase;
    readonly validateImpersonationToken: ValidateImpersonationTokenUseCase;
    readonly recordImpersonatedAction: RecordImpersonatedActionUseCase;
    readonly retryFailedEvent: RetryFailedEventUseCase;
    readonly recordJobRun: RecordJobRunUseCase;
  };
  readonly queries: {
    readonly searchBusinesses: SearchBusinessesQuery;
    readonly getBusinessDetail: GetBusinessDetailQuery;
    readonly listVerificationQueue: ListVerificationQueueQuery;
    readonly getVerificationRequest: GetVerificationRequestQuery;
    readonly listPlatformAdmins: ListPlatformAdminsQuery;
    readonly getGlobalSettings: GetGlobalSettingsQuery;
    readonly getPublicSettings: GetPublicSettingsQuery;
    readonly listCategoryTaxonomy: ListCategoryTaxonomyQuery;
    readonly listModerationQueue: ListModerationQueueQuery;
    readonly listMyReports: ListMyReportsQuery;
    readonly listRiskSignals: ListRiskSignalsQuery;
    readonly listBlocklist: ListBlocklistQuery;
    readonly checkBlocklist: CheckBlocklistQuery;
    readonly getSystemHealth: GetSystemHealthQuery;
    readonly listFailedEvents: ListFailedEventsQuery;
    readonly listJobRuns: ListJobRunsQuery;
    readonly listWebhookLogs: ListWebhookLogsQuery;
    readonly listAdminActions: ListAdminActionsQuery;
  };
  /** Subscribers to register with the event dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
  /** Ports other modules receive from the composition root. */
  readonly ports: {
    readonly reportContent: ReportContent;
    readonly riskSignalSink: RiskSignalSink;
    readonly blocklistLookup: BlocklistLookup;
    readonly moderationActions: ModerationActionPort;
  };
}

export function createPlatformAdminModule(deps: PlatformAdminDeps): PlatformAdminModule {
  const reportContent = new ReportContentUseCase(deps);
  return {
    useCases: {
      decideVerification: new DecideVerificationUseCase(deps),
      overridePlan: new OverridePlanUseCase(deps),
      suspendBusiness: new SuspendBusinessUseCase(deps),
      reactivateBusiness: new ReactivateBusinessUseCase(deps),
      grantPlatformAdmin: new GrantPlatformAdminUseCase(deps),
      revokePlatformAdmin: new RevokePlatformAdminUseCase(deps),
      updateGlobalSettings: new UpdateGlobalSettingsUseCase(deps),
      upsertCategory: new UpsertCategoryUseCase(deps),
      reorderCategories: new ReorderCategoriesUseCase(deps),
      reportContent,
      decideModeration: new DecideModerationUseCase(deps),
      resolveRiskSignal: new ResolveRiskSignalUseCase(deps),
      recordRiskSignal: new RecordRiskSignalUseCase(deps),
      addToBlocklist: new AddToBlocklistUseCase(deps),
      removeFromBlocklist: new RemoveFromBlocklistUseCase(deps),
      startImpersonation: new StartImpersonationUseCase(deps),
      endImpersonation: new EndImpersonationUseCase(deps),
      validateImpersonationToken: new ValidateImpersonationTokenUseCase(deps),
      recordImpersonatedAction: new RecordImpersonatedActionUseCase(deps),
      retryFailedEvent: new RetryFailedEventUseCase(deps),
      recordJobRun: new RecordJobRunUseCase(deps),
    },
    queries: {
      searchBusinesses: new SearchBusinessesQuery(deps),
      getBusinessDetail: new GetBusinessDetailQuery(deps),
      listVerificationQueue: new ListVerificationQueueQuery(deps),
      getVerificationRequest: new GetVerificationRequestQuery(deps),
      listPlatformAdmins: new ListPlatformAdminsQuery(deps),
      getGlobalSettings: new GetGlobalSettingsQuery(deps),
      getPublicSettings: new GetPublicSettingsQuery(deps),
      listCategoryTaxonomy: new ListCategoryTaxonomyQuery(deps),
      listModerationQueue: new ListModerationQueueQuery(deps),
      listMyReports: new ListMyReportsQuery(deps),
      listRiskSignals: new ListRiskSignalsQuery(deps),
      listBlocklist: new ListBlocklistQuery(deps),
      checkBlocklist: new CheckBlocklistQuery(deps),
      getSystemHealth: new GetSystemHealthQuery(deps),
      listFailedEvents: new ListFailedEventsQuery(deps),
      listJobRuns: new ListJobRunsQuery(deps),
      listWebhookLogs: new ListWebhookLogsQuery(deps),
      listAdminActions: new ListAdminActionsQuery(deps),
    },
    handlers: [foldMergedCustomersHandler(deps)],
    ports: {
      reportContent,
      riskSignalSink: deps.riskSink,
      blocklistLookup: deps.blocklistLookup,
      moderationActions: deps.moderationActions,
    },
  };
}
