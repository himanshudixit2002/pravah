import { type AnyEventHandler } from '@pravah/events';
import { ActivateCampaignUseCase } from './campaigns/activate-campaign';
import { ArchiveCampaignUseCase } from './campaigns/archive-campaign';
import { CreateCampaignUseCase } from './campaigns/create-campaign';
import { EndCampaignUseCase } from './campaigns/end-campaign';
import { PauseCampaignUseCase } from './campaigns/pause-campaign';
import { PreviewCampaignUseCase } from './campaigns/preview-campaign';
import {
  GetCampaignAnalyticsQuery,
  GetCampaignQuery,
  ListCampaignsQuery,
  ListTemplatesQuery,
} from './campaigns/queries';
import { ResumeCampaignUseCase } from './campaigns/resume-campaign';
import { ScheduleTickUseCase } from './campaigns/schedule-tick';
import { SimulateCampaignUseCase } from './campaigns/simulate-campaign';
import { UpdateCampaignUseCase } from './campaigns/update-campaign';
import { ValidateRulesUseCase } from './campaigns/validate-rules';
import { GetClaimStatusQuery, ListClaimsQueueQuery, ListMyClaimsQuery } from './claims/claim-queries';
import { ImportSalesCsvUseCase } from './claims/import-sales-csv';
import { ReviewClaimUseCase } from './claims/review-claim';
import { SubmitClaimByInvoiceNumberUseCase } from './claims/submit-claim-by-invoice-number';
import { SubmitClaimByQrUseCase } from './claims/submit-claim-by-qr';
import { SubmitExternalClaimUseCase } from './claims/submit-external-claim';
import { ApplyRewardToCartUseCase } from './codes/apply-reward-to-cart';
import { ClaimVoucherCodeUseCase } from './codes/claim-voucher-code';
import { ListCouponsQuery, SetCouponStatusUseCase } from './codes/coupon-admin';
import { CreateCouponUseCase } from './codes/create-coupon';
import { HoldQuotedRewardUseCase } from './codes/hold-quoted-reward';
import { RedeemVoucherUseCase } from './codes/redeem-voucher';
import { ReleaseReservationUseCase } from './codes/release-reservation';
import { RunCodeGenerationUseCase } from './codes/run-code-generation';
import { GetCodeJobQuery, StartCodeGenerationUseCase } from './codes/start-code-generation';
import { ValidateCodeUseCase } from './codes/validate-code';
import { ExpireVouchersUseCase, SendExpiryRemindersUseCase } from './codes/voucher-jobs';
import { type RewardsDeps } from './deps';
import { ExplainRewardQuery } from './evaluation/explain-reward';
import { clawbackRefundHandler, clawbackVoidedInvoiceHandler } from './handlers/clawback-handlers';
import {
  evaluateIssuedInvoiceHandler,
  finalizeRedemptionsHandler,
  recordPaymentMethodHandler,
} from './handlers/invoice-handlers';
import {
  evaluateApprovedClaimHandler,
  foldMergedCustomersHandler,
  rewardReferralHandler,
} from './handlers/other-handlers';
import { GetVoucherQrQuery, GetWalletQuery, ListVouchersQuery } from './wallet/wallet-queries';

/** Every use case, query and event handler of the rewards context over one set of dependencies. */
export interface RewardsModule {
  readonly useCases: {
    readonly createCampaign: CreateCampaignUseCase;
    readonly updateCampaign: UpdateCampaignUseCase;
    readonly validateRules: ValidateRulesUseCase;
    readonly previewCampaign: PreviewCampaignUseCase;
    readonly simulateCampaign: SimulateCampaignUseCase;
    readonly activateCampaign: ActivateCampaignUseCase;
    readonly pauseCampaign: PauseCampaignUseCase;
    readonly resumeCampaign: ResumeCampaignUseCase;
    readonly endCampaign: EndCampaignUseCase;
    readonly archiveCampaign: ArchiveCampaignUseCase;
    readonly scheduleTick: ScheduleTickUseCase;
    readonly createCoupon: CreateCouponUseCase;
    readonly setCouponStatus: SetCouponStatusUseCase;
    readonly startCodeGeneration: StartCodeGenerationUseCase;
    readonly runCodeGeneration: RunCodeGenerationUseCase;
    readonly validateCode: ValidateCodeUseCase;
    readonly applyRewardToCart: ApplyRewardToCartUseCase;
    readonly holdQuotedReward: HoldQuotedRewardUseCase;
    readonly releaseReservation: ReleaseReservationUseCase;
    readonly redeemVoucher: RedeemVoucherUseCase;
    readonly claimVoucherCode: ClaimVoucherCodeUseCase;
    readonly expireVouchers: ExpireVouchersUseCase;
    readonly sendExpiryReminders: SendExpiryRemindersUseCase;
    readonly submitClaimByQr: SubmitClaimByQrUseCase;
    readonly submitClaimByInvoiceNumber: SubmitClaimByInvoiceNumberUseCase;
    readonly submitExternalClaim: SubmitExternalClaimUseCase;
    readonly reviewClaim: ReviewClaimUseCase;
    readonly importSalesCsv: ImportSalesCsvUseCase;
  };
  readonly queries: {
    readonly getCampaign: GetCampaignQuery;
    readonly listCampaigns: ListCampaignsQuery;
    readonly getCampaignAnalytics: GetCampaignAnalyticsQuery;
    readonly listTemplates: ListTemplatesQuery;
    readonly explainReward: ExplainRewardQuery;
    readonly listVouchers: ListVouchersQuery;
    readonly listCoupons: ListCouponsQuery;
    readonly getCodeJob: GetCodeJobQuery;
    readonly listClaimsQueue: ListClaimsQueueQuery;
    readonly listMyClaims: ListMyClaimsQuery;
    readonly getClaimStatus: GetClaimStatusQuery;
    readonly getWallet: GetWalletQuery;
    readonly getVoucherQr: GetVoucherQrQuery;
  };
  /** Subscribers for the event dispatcher (names `rewards.<purpose>`). */
  readonly handlers: readonly AnyEventHandler[];
}

export function createRewardsHandlers(deps: RewardsDeps): readonly AnyEventHandler[] {
  return [
    evaluateIssuedInvoiceHandler(deps),
    finalizeRedemptionsHandler(deps),
    recordPaymentMethodHandler(deps),
    clawbackVoidedInvoiceHandler(deps),
    clawbackRefundHandler(deps),
    foldMergedCustomersHandler(deps),
    evaluateApprovedClaimHandler(deps),
    rewardReferralHandler(deps),
  ];
}

export function createRewardsModule(deps: RewardsDeps): RewardsModule {
  return {
    useCases: {
      createCampaign: new CreateCampaignUseCase(deps),
      updateCampaign: new UpdateCampaignUseCase(deps),
      validateRules: new ValidateRulesUseCase(deps),
      previewCampaign: new PreviewCampaignUseCase(deps),
      simulateCampaign: new SimulateCampaignUseCase(deps),
      activateCampaign: new ActivateCampaignUseCase(deps),
      pauseCampaign: new PauseCampaignUseCase(deps),
      resumeCampaign: new ResumeCampaignUseCase(deps),
      endCampaign: new EndCampaignUseCase(deps),
      archiveCampaign: new ArchiveCampaignUseCase(deps),
      scheduleTick: new ScheduleTickUseCase(deps),
      createCoupon: new CreateCouponUseCase(deps),
      setCouponStatus: new SetCouponStatusUseCase(deps),
      startCodeGeneration: new StartCodeGenerationUseCase(deps),
      runCodeGeneration: new RunCodeGenerationUseCase(deps),
      validateCode: new ValidateCodeUseCase(deps),
      applyRewardToCart: new ApplyRewardToCartUseCase(deps),
      holdQuotedReward: new HoldQuotedRewardUseCase(deps),
      releaseReservation: new ReleaseReservationUseCase(deps),
      redeemVoucher: new RedeemVoucherUseCase(deps),
      claimVoucherCode: new ClaimVoucherCodeUseCase(deps),
      expireVouchers: new ExpireVouchersUseCase(deps),
      sendExpiryReminders: new SendExpiryRemindersUseCase(deps),
      submitClaimByQr: new SubmitClaimByQrUseCase(deps),
      submitClaimByInvoiceNumber: new SubmitClaimByInvoiceNumberUseCase(deps),
      submitExternalClaim: new SubmitExternalClaimUseCase(deps),
      reviewClaim: new ReviewClaimUseCase(deps),
      importSalesCsv: new ImportSalesCsvUseCase(deps),
    },
    queries: {
      getCampaign: new GetCampaignQuery(deps),
      listCampaigns: new ListCampaignsQuery(deps),
      getCampaignAnalytics: new GetCampaignAnalyticsQuery(deps),
      listTemplates: new ListTemplatesQuery(),
      explainReward: new ExplainRewardQuery(deps),
      listVouchers: new ListVouchersQuery(deps),
      listCoupons: new ListCouponsQuery(deps),
      getCodeJob: new GetCodeJobQuery(deps),
      listClaimsQueue: new ListClaimsQueueQuery(deps),
      listMyClaims: new ListMyClaimsQuery(deps),
      getClaimStatus: new GetClaimStatusQuery(deps),
      getWallet: new GetWalletQuery(deps),
      getVoucherQr: new GetVoucherQrQuery(deps),
    },
    handlers: createRewardsHandlers(deps),
  };
}
