import { type AnyEventHandler } from '@pravah/events';
import { AddFreeEntryUseCase } from './add-free-entry';
import { AdjustPrizeStockUseCase } from './adjust-prize-stock';
import { ApplyReferralUseCase } from './apply-referral';
import { CancelDrawUseCase } from './cancel-draw';
import { ClaimPrizeUseCase } from './claim-prize';
import { CommitDrawUseCase } from './commit-draw';
import { ConfigureInstantWinUseCase } from './configure-instant-win';
import { ConfigureLoyaltyUseCase } from './configure-loyalty';
import { CreateDrawUseCase } from './create-draw';
import { CreatePrizeUseCase } from './create-prize';
import { CreateReferralCodeUseCase } from './create-referral-code';
import { type EngagementDeps } from './deps';
import { EarnPointsUseCase } from './earn-points';
import { EvaluateTierUseCase } from './evaluate-tier';
import { ExpirePointsUseCase } from './expire-points';
import { ForfeitExpiredPrizesUseCase } from './forfeit-expired-prizes';
import { foldCustomersOnMergeHandler } from './handlers/customer-merged';
import {
  earnPointsOnInvoiceHandler,
  excludeEntriesOnInvoiceVoidedHandler,
  qualifyReferralOnInvoiceHandler,
  reversePointsOnInvoiceVoidedHandler,
} from './handlers/invoice-handlers';
import { rewardGrantedHandler } from './handlers/reward-granted';
import { reversePointsOnRewardRevokedHandler } from './handlers/reward-revoked';
import { MarkPrizeDeliveredUseCase } from './mark-prize-delivered';
import { OptInWinnerPhotoUseCase } from './opt-in-winner-photo';
import { PlayInstantWinUseCase } from './play-instant-win';
import { QualifyReferralUseCase } from './qualify-referral';
import {
  ListMyEntriesQuery,
  ListMyPlaysQuery,
  ListMyWinningsQuery,
} from './queries/customer-views';
import { GetDrawQuery, ListDrawsQuery } from './queries/draws';
import { GetInstantWinConfigQuery, GetPlayRevealQuery } from './queries/instant-win';
import { ListPrizesQuery } from './queries/list-prizes';
import {
  GetLoyaltyProgramQuery,
  GetLoyaltySummaryQuery,
  ListPointsLedgerQuery,
} from './queries/loyalty';
import {
  GetDrawPublicQuery,
  GetDrawVerificationQuery,
  VerifyDrawProofUseCase,
} from './queries/public-draws';
import { GetReferralLinkQuery, ListReferralsQuery } from './queries/referrals';
import { GetWinnersWallQuery, ListWinnersQuery } from './queries/winners';
import { RedeemPointsUseCase } from './redeem-points';
import { RunDrawUseCase } from './run-draw';
import { RunDueDrawsUseCase } from './run-due-draws';
import { ScheduleDrawUseCase } from './schedule-draw';
import { StartFulfilmentUseCase } from './start-fulfilment';
import { UpdateDrawUseCase } from './update-draw';
import { UpdatePrizeUseCase } from './update-prize';
import { VerifyWinnerUseCase } from './verify-winner';

/** Every use case, query, job and handler of the context, wired to one set of dependencies. */
export interface EngagementModule {
  readonly useCases: {
    readonly createPrize: CreatePrizeUseCase;
    readonly updatePrize: UpdatePrizeUseCase;
    readonly adjustPrizeStock: AdjustPrizeStockUseCase;
    readonly createDraw: CreateDrawUseCase;
    readonly updateDraw: UpdateDrawUseCase;
    readonly scheduleDraw: ScheduleDrawUseCase;
    readonly commitDraw: CommitDrawUseCase;
    readonly runDraw: RunDrawUseCase;
    readonly cancelDraw: CancelDrawUseCase;
    readonly addFreeEntry: AddFreeEntryUseCase;
    readonly claimPrize: ClaimPrizeUseCase;
    readonly verifyWinner: VerifyWinnerUseCase;
    readonly startFulfilment: StartFulfilmentUseCase;
    readonly markPrizeDelivered: MarkPrizeDeliveredUseCase;
    readonly optInWinnerPhoto: OptInWinnerPhotoUseCase;
    readonly configureInstantWin: ConfigureInstantWinUseCase;
    readonly playInstantWin: PlayInstantWinUseCase;
    readonly configureLoyalty: ConfigureLoyaltyUseCase;
    readonly redeemPoints: RedeemPointsUseCase;
    readonly evaluateTier: EvaluateTierUseCase;
    readonly createReferralCode: CreateReferralCodeUseCase;
    readonly applyReferral: ApplyReferralUseCase;
    readonly verifyDrawProof: VerifyDrawProofUseCase;
  };
  /** Called by event handlers; exposed for workers that replay facts. */
  readonly services: {
    readonly earnPoints: EarnPointsUseCase;
    readonly qualifyReferral: QualifyReferralUseCase;
  };
  /** Scheduled jobs (pg_cron → Edge Functions), run with a worker context. */
  readonly jobs: {
    readonly runDueDraws: RunDueDrawsUseCase;
    readonly forfeitExpiredPrizes: ForfeitExpiredPrizesUseCase;
    readonly expirePoints: ExpirePointsUseCase;
  };
  readonly queries: {
    readonly listPrizes: ListPrizesQuery;
    readonly getDraw: GetDrawQuery;
    readonly listDraws: ListDrawsQuery;
    readonly getDrawPublic: GetDrawPublicQuery;
    readonly getDrawVerification: GetDrawVerificationQuery;
    readonly listMyEntries: ListMyEntriesQuery;
    readonly listMyPlays: ListMyPlaysQuery;
    readonly listMyWinnings: ListMyWinningsQuery;
    readonly getWinnersWall: GetWinnersWallQuery;
    readonly listWinners: ListWinnersQuery;
    readonly getPlayReveal: GetPlayRevealQuery;
    readonly getInstantWinConfig: GetInstantWinConfigQuery;
    readonly getLoyaltySummary: GetLoyaltySummaryQuery;
    readonly getLoyaltyProgram: GetLoyaltyProgramQuery;
    readonly listPointsLedger: ListPointsLedgerQuery;
    readonly getReferralLink: GetReferralLinkQuery;
    readonly listReferrals: ListReferralsQuery;
  };
  /** Subscribers to register with the event dispatcher (names `engagement.<purpose>`). */
  readonly handlers: readonly AnyEventHandler[];
}

export function createEngagementModule(deps: EngagementDeps): EngagementModule {
  const earnPoints = new EarnPointsUseCase(deps);
  const qualifyReferral = new QualifyReferralUseCase(deps);
  const commitDraw = new CommitDrawUseCase(deps);
  const runDraw = new RunDrawUseCase(deps);
  return {
    useCases: {
      createPrize: new CreatePrizeUseCase(deps),
      updatePrize: new UpdatePrizeUseCase(deps),
      adjustPrizeStock: new AdjustPrizeStockUseCase(deps),
      createDraw: new CreateDrawUseCase(deps),
      updateDraw: new UpdateDrawUseCase(deps),
      scheduleDraw: new ScheduleDrawUseCase(deps),
      commitDraw,
      runDraw,
      cancelDraw: new CancelDrawUseCase(deps),
      addFreeEntry: new AddFreeEntryUseCase(deps),
      claimPrize: new ClaimPrizeUseCase(deps),
      verifyWinner: new VerifyWinnerUseCase(deps),
      startFulfilment: new StartFulfilmentUseCase(deps),
      markPrizeDelivered: new MarkPrizeDeliveredUseCase(deps),
      optInWinnerPhoto: new OptInWinnerPhotoUseCase(deps),
      configureInstantWin: new ConfigureInstantWinUseCase(deps),
      playInstantWin: new PlayInstantWinUseCase(deps),
      configureLoyalty: new ConfigureLoyaltyUseCase(deps),
      redeemPoints: new RedeemPointsUseCase(deps),
      evaluateTier: new EvaluateTierUseCase(deps),
      createReferralCode: new CreateReferralCodeUseCase(deps),
      applyReferral: new ApplyReferralUseCase(deps),
      verifyDrawProof: new VerifyDrawProofUseCase(),
    },
    services: { earnPoints, qualifyReferral },
    jobs: {
      runDueDraws: new RunDueDrawsUseCase(deps, commitDraw, runDraw),
      forfeitExpiredPrizes: new ForfeitExpiredPrizesUseCase(deps),
      expirePoints: new ExpirePointsUseCase(deps),
    },
    queries: {
      listPrizes: new ListPrizesQuery(deps),
      getDraw: new GetDrawQuery(deps),
      listDraws: new ListDrawsQuery(deps),
      getDrawPublic: new GetDrawPublicQuery(deps),
      getDrawVerification: new GetDrawVerificationQuery(deps),
      listMyEntries: new ListMyEntriesQuery(deps),
      listMyPlays: new ListMyPlaysQuery(deps),
      listMyWinnings: new ListMyWinningsQuery(deps),
      getWinnersWall: new GetWinnersWallQuery(deps),
      listWinners: new ListWinnersQuery(deps),
      getPlayReveal: new GetPlayRevealQuery(deps),
      getInstantWinConfig: new GetInstantWinConfigQuery(deps),
      getLoyaltySummary: new GetLoyaltySummaryQuery(deps),
      getLoyaltyProgram: new GetLoyaltyProgramQuery(deps),
      listPointsLedger: new ListPointsLedgerQuery(deps),
      getReferralLink: new GetReferralLinkQuery(deps),
      listReferrals: new ListReferralsQuery(deps),
    },
    handlers: [
      rewardGrantedHandler(deps, earnPoints),
      earnPointsOnInvoiceHandler(deps, earnPoints),
      qualifyReferralOnInvoiceHandler(deps, qualifyReferral),
      excludeEntriesOnInvoiceVoidedHandler(deps),
      reversePointsOnInvoiceVoidedHandler(deps),
      reversePointsOnRewardRevokedHandler(deps),
      foldCustomersOnMergeHandler(deps),
    ],
  };
}
