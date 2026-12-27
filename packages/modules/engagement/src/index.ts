/**
 * @pravah/engagement public API. Other modules import only from this file (contract suites ship
 * separately through `@pravah/engagement/testing`, for tests only).
 *
 * Gifts and prizes, provably fair lucky draws (commit-reveal: seed commitment and entry list hash before
 * the draw, `HMAC-SHA256(seed, entropy || entryListHash)` driving a deterministic Fisher–Yates, a public
 * proof anyone can verify with `verifyDraw`), winners and the masked winners wall, instant-win games
 * decided on the server, loyalty points on an immutable ledger with FIFO expiry and tiers, and referrals
 * with fraud checks.
 */
export const MODULE_NAME = 'engagement' as const;

// Domain: errors, ids, state machines
export { EngagementErrors, type EngagementErrorCode } from './domain/errors';
export type {
  CampaignId,
  DrawEntryId,
  DrawId,
  DrawTierId,
  FileId,
  InstantWinPlayId,
  InvoiceId,
  LedgerEntryId,
  PrizeId,
  ReferralCodeId,
  ReferralId,
  WinnerId,
} from './domain/ids';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export { type PendingEvent } from './domain/pending-event';

// Domain: fairness protocol and draws
export {
  sha256,
  sha256Hex,
  hmacSha256,
  HmacSha256,
  toHex,
  fromHex,
  utf8,
} from './domain/crypto/sha256';
export {
  DRAW_ALGORITHM_VERSION,
  MAX_DRAW_TICKETS,
  MAX_ENTRY_WEIGHT,
  SEED_BYTES,
  canonicalEntryList,
  drawDigest,
  entryListHash,
  participantKey,
  seedCommitment,
  seedFromBytes,
  type DrawTicketEntry,
} from './domain/draw/fairness';
export { DigestRandomness } from './domain/draw/digest-randomness';
export {
  positionsOf,
  runDraw,
  tierSpecProblem,
  type DrawOutcome,
  type DrawPick,
  type DrawTierSpec,
  type RunDrawInput,
  type UnfilledPositions,
} from './domain/draw/run-draw';
export {
  buildDrawProof,
  verifyDraw,
  verifyDrawDetailed,
  type DrawProof,
  type DrawProofChecks,
  type DrawVerification,
  type ExcludedEntry,
  type PublishedCommitments,
} from './domain/draw/proof';
export {
  DRAW_EVENTS,
  DRAW_MODES,
  DRAW_STATUSES,
  ENTROPY_SOURCES,
  drawStatusMachine,
  type DrawEvent,
  type DrawMode,
  type DrawStatus,
  type EntropySource,
} from './domain/draw/draw-status';
export {
  Draw,
  isoDateIn,
  verificationPathOf,
  type DrawEntropy,
  type DrawProps,
  type DrawResultRow,
  type DrawSettings,
  type NewDraw,
} from './domain/draw/draw';
export { stockNeededByPrize, tierByNo, validateTiers, type DrawTier } from './domain/draw/tiers';
export {
  DEFAULT_COMPLIANCE,
  eligibilityProblem,
  validateCompliance,
  type DrawCompliance,
  type EntrantDeclaration,
} from './domain/draw/compliance';
export {
  ENTRY_SOURCES,
  ENTRY_STATUSES,
  INELIGIBLE_REASONS,
  clampWeight,
  markIneligible,
  toTicket,
  type DrawEntryProps,
  type EntrySource,
  type EntryStatus,
  type IneligibleReason,
} from './domain/draw/entry';
export {
  countdownOf,
  revealSequence,
  type DrawCountdown,
  type DrawPhase,
  type RevealStep,
} from './domain/draw/reveal';

// Domain: prizes, winners, masking
export {
  COST_SOURCES,
  FULFILMENT_METHODS,
  Prize,
  type CostSource,
  type FulfilmentMethod,
  type NewPrize,
  type PrizePatch,
  type PrizeProps,
} from './domain/prize';
export {
  AWAITING_CLAIM,
  WINNER_STATUSES,
  Winner,
  winnerStatusMachine,
  type DeliveryAddress,
  type ForfeitReason,
  type FulfilmentDetails,
  type PrizeClaimDetails,
  type WinnerProps,
  type WinnerStatus,
} from './domain/winner';
export {
  ANONYMOUS_NAME,
  maskIdentity,
  maskName,
  maskPhone,
  type MaskedIdentity,
} from './domain/masked-identity';

// Domain: instant win
export {
  GAMES,
  ODDS_TOTAL_BP,
  budgetRemaining,
  configureInstantWin,
  isWinning,
  validateSegments,
  type Game,
  type InstantWinConfigProps,
  type InstantWinSegment,
} from './domain/instant-win/config';
export {
  affordableCost,
  decideOutcome,
  fallbackSegment,
  rollOutcome,
  segmentForRoll,
  type InstantWinOutcome,
  type OutcomeRolls,
} from './domain/instant-win/decide-outcome';
export {
  InstantWinPlay,
  PLAY_STATUSES,
  playStatusMachine,
  type InstantWinPlayProps,
  type PlayReveal,
  type PlayStatus,
  type SegmentView,
} from './domain/instant-win/play';

// Domain: loyalty
export {
  BASE_MULTIPLIER_BP,
  DEFAULT_TIERS,
  VOID_POLICIES,
  configureProgram,
  defaultReferralSettings,
  pointsValue,
  validateTierDefinitions,
  type LoyaltyProgramProps,
  type LoyaltyTierDefinition,
  type ReferralSettings,
  type VoidPolicy,
} from './domain/loyalty/program';
export {
  evaluateTier,
  findTier,
  tierForPoints,
  tierProgress,
  type TierProgress,
} from './domain/loyalty/tiers';
export {
  computeInvoicePoints,
  multiplierBonus,
  parseMultiplierBp,
  type EarnBreakdown,
} from './domain/loyalty/earn';
export {
  consume,
  expiredLots,
  expiringSoon,
  fifoOrder,
  remainingTotal,
  type PointsLot,
} from './domain/loyalty/lots';
export {
  BASE_EARN_SOURCES,
  LEDGER_KINDS,
  LEDGER_SOURCES,
  hasConsistentRunningBalance,
  type LedgerKind,
  type PointsLedgerEntry,
} from './domain/loyalty/ledger';
export {
  LoyaltyAccount,
  type LoyaltyAccountProps,
  type TierChangeReason,
} from './domain/loyalty/account';

// Domain: referrals
export {
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  generateReferralCode,
  normalizeReferralCode,
  referralLink,
} from './domain/referral/code';
export {
  FRAUD_FLAGS,
  assessFlags,
  assessReferral,
  identityFlags,
  isSuspicious,
  type FraudAssessment,
  type ReferralFraudFacts,
} from './domain/referral/fraud';
export {
  REFERRAL_STATUSES,
  Referral,
  referralStatusMachine,
  type ReferralCodeProps,
  type ReferralProps,
  type ReferralStatus,
} from './domain/referral/referral';

// Domain: ports and read models
export * from './domain/ports';
export * from './domain/read-models';

// Contracts
export * from './contracts';

// Application
export {
  DEFAULT_ENGAGEMENT_CONFIG,
  type EngagementConfig,
  type EngagementDeps,
} from './application/deps';
export { createEngagementModule, type EngagementModule } from './application/module';
export { PERMISSIONS, isWorker, workerContext } from './application/access';
export { stampEvents, publishFrom } from './application/events';
export * from './application/dto';
export { CreatePrizeUseCase } from './application/create-prize';
export { UpdatePrizeUseCase } from './application/update-prize';
export { AdjustPrizeStockUseCase } from './application/adjust-prize-stock';
export { CreateDrawUseCase } from './application/create-draw';
export { UpdateDrawUseCase } from './application/update-draw';
export { ScheduleDrawUseCase } from './application/schedule-draw';
export { CommitDrawUseCase } from './application/commit-draw';
export { RunDrawUseCase } from './application/run-draw';
export { CancelDrawUseCase } from './application/cancel-draw';
export { RunDueDrawsUseCase, type DueDrawsReport } from './application/run-due-draws';
export { AddFreeEntryUseCase } from './application/add-free-entry';
export { ClaimPrizeUseCase } from './application/claim-prize';
export { VerifyWinnerUseCase } from './application/verify-winner';
export { StartFulfilmentUseCase } from './application/start-fulfilment';
export { MarkPrizeDeliveredUseCase } from './application/mark-prize-delivered';
export { ForfeitExpiredPrizesUseCase } from './application/forfeit-expired-prizes';
export { OptInWinnerPhotoUseCase } from './application/opt-in-winner-photo';
export { ConfigureInstantWinUseCase } from './application/configure-instant-win';
export { PlayInstantWinUseCase } from './application/play-instant-win';
export { ConfigureLoyaltyUseCase } from './application/configure-loyalty';
export {
  EarnPointsUseCase,
  type InvoiceEarnFact,
  type MultiplierFact,
  type RewardPointsFact,
} from './application/earn-points';
export { RedeemPointsUseCase } from './application/redeem-points';
export { ExpirePointsUseCase } from './application/expire-points';
export { EvaluateTierUseCase } from './application/evaluate-tier';
export { CreateReferralCodeUseCase } from './application/create-referral-code';
export { ApplyReferralUseCase } from './application/apply-referral';
export { QualifyReferralUseCase, type QualifyingInvoiceFact } from './application/qualify-referral';
export { ListPrizesQuery } from './application/queries/list-prizes';
export { GetDrawQuery, ListDrawsQuery } from './application/queries/draws';
export {
  GetDrawPublicQuery,
  GetDrawVerificationQuery,
  VerifyDrawProofUseCase,
} from './application/queries/public-draws';
export {
  ListMyEntriesQuery,
  ListMyPlaysQuery,
  ListMyWinningsQuery,
} from './application/queries/customer-views';
export { GetWinnersWallQuery, ListWinnersQuery } from './application/queries/winners';
export { GetInstantWinConfigQuery, GetPlayRevealQuery } from './application/queries/instant-win';
export {
  GetLoyaltyProgramQuery,
  GetLoyaltySummaryQuery,
  ListPointsLedgerQuery,
} from './application/queries/loyalty';
export { GetReferralLinkQuery, ListReferralsQuery } from './application/queries/referrals';
export { rewardGrantedHandler } from './application/handlers/reward-granted';
export {
  earnPointsOnInvoiceHandler,
  excludeEntriesOnInvoiceVoidedHandler,
  qualifyReferralOnInvoiceHandler,
  reversePointsOnInvoiceVoidedHandler,
} from './application/handlers/invoice-handlers';
export { reversePointsOnRewardRevokedHandler } from './application/handlers/reward-revoked';
export { foldCustomersOnMergeHandler } from './application/handlers/customer-merged';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported here:
// importing this entry point must never load Vitest at runtime (ADR-0085 pattern).
export * from './infrastructure/in-memory';
export {
  AnnouncedEntropySource,
  MockCaptchaVerifier,
  ProgramRateValueSource,
} from './infrastructure/services';
export {
  PlatformAdminBlocklistLookup,
  PlatformAdminRiskSignalSink,
} from './infrastructure/platform-admin-adapters';
export { cursorOf, parseCursor, type KeysetCursor } from './infrastructure/cursor';
export {
  createInMemoryEngagement,
  createSupabaseEngagement,
  createSupabaseEngagementDeps,
  type InMemoryEngagement,
  type InMemoryEngagementOptions,
  type SupabaseEngagementOptions,
} from './infrastructure/factories';
export * from './infrastructure/supabase';
export {
  DrawProofsTablePublisher,
  outboxAppendedBySql,
  type ProofFileUploader,
} from './infrastructure/supabase/publishers';
export {
  CustomersModuleDirectory,
  type CustomersModulePorts,
} from './infrastructure/customers-directory';
export { EngagementEventFactory } from './infrastructure/test-events';
export {
  FakeEngagementEntitlements,
  createEngagementTestKit,
  type EngagementTestKit,
} from './infrastructure/test-kit';
