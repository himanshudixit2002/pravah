import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the engagement context. SQL functions raise `'<CODE>: detail'` and the Supabase
 * adapters map the leading code back to these factories, so one list serves both sides.
 */
export const EngagementErrors = {
  // Prizes
  PrizeNotFound: defineError('PRIZE_NOT_FOUND', 'Prize not found'),
  PrizeInactive: defineError('PRIZE_INACTIVE', 'This prize is no longer offered'),
  PrizeStockInsufficient: defineError(
    'PRIZE_STOCK_INSUFFICIENT',
    'Not enough prize stock for this action',
  ),
  // Draws
  DrawNotFound: defineError('DRAW_NOT_FOUND', 'Draw not found'),
  DrawNotEditable: defineError('DRAW_NOT_EDITABLE', 'Only draft draws can be edited'),
  DrawTiersInvalid: defineError('DRAW_TIERS_INVALID', 'Check the prize tiers of this draw'),
  DrawScheduleInvalid: defineError(
    'DRAW_SCHEDULE_INVALID',
    'Entries must close before the draw, and both must be in the future',
  ),
  DrawNotDue: defineError('DRAW_NOT_DUE', 'This draw cannot run before its announced time'),
  DrawEntriesClosed: defineError('DRAW_ENTRIES_CLOSED', 'Entries for this draw are closed'),
  DrawNoEntries: defineError('DRAW_NO_ENTRIES', 'This draw has no eligible entries'),
  DrawSeedMismatch: defineError(
    'DRAW_SEED_MISMATCH',
    'The revealed seed does not match the published commitment',
  ),
  DrawEntryListMismatch: defineError(
    'DRAW_ENTRY_LIST_MISMATCH',
    'The entry list does not match the published hash',
  ),
  DrawEntropyMismatch: defineError(
    'DRAW_ENTROPY_MISMATCH',
    'The entropy value differs from the one announced',
  ),
  DrawResultsInvalid: defineError('DRAW_RESULTS_INVALID', 'The draw results are not consistent'),
  DrawProofInvalid: defineError('DRAW_PROOF_INVALID', 'This draw proof is malformed'),
  DrawSecretUnavailable: defineError(
    'DRAW_SECRET_UNAVAILABLE',
    'The draw seed is only revealed once the draw runs',
  ),
  FreeEntryDisabled: defineError('FREE_ENTRY_DISABLED', 'This draw does not accept free entries'),
  FreeEntryDuplicate: defineError(
    'FREE_ENTRY_DUPLICATE',
    'You already have a free entry in this draw',
  ),
  CaptchaFailed: defineError('ENGAGEMENT_CAPTCHA_FAILED', 'Please complete the CAPTCHA again'),
  NotACustomer: defineError(
    'ENGAGEMENT_NOT_A_CUSTOMER',
    'Link your account to this business before taking part',
  ),
  IneligibleRegion: defineError(
    'ENGAGEMENT_INELIGIBLE_REGION',
    'This promotion is not open in your region',
  ),
  IneligibleAge: defineError(
    'ENGAGEMENT_INELIGIBLE_AGE',
    'Confirm that you meet the minimum age for this promotion',
  ),
  // Winners
  WinnerNotFound: defineError('WINNER_NOT_FOUND', 'Winner not found'),
  ClaimDeadlinePassed: defineError(
    'CLAIM_DEADLINE_PASSED',
    'The deadline to claim this prize has passed',
  ),
  ClaimMethodUnavailable: defineError(
    'CLAIM_METHOD_UNAVAILABLE',
    'This prize cannot be fulfilled that way',
  ),
  ClaimDetailsInvalid: defineError(
    'CLAIM_DETAILS_INVALID',
    'Add a delivery address or choose a pickup slot',
  ),
  // Instant win
  InstantWinNotConfigured: defineError(
    'INSTANT_WIN_NOT_CONFIGURED',
    'This campaign has no instant-win game',
  ),
  InstantWinConfigInvalid: defineError(
    'INSTANT_WIN_CONFIG_INVALID',
    'Check the segments and odds of this game',
  ),
  InstantWinInactive: defineError('INSTANT_WIN_INACTIVE', 'This game is paused'),
  InstantWinPlayNotFound: defineError('INSTANT_WIN_PLAY_NOT_FOUND', 'Play not found'),
  InstantWinAlreadyPlayed: defineError('INSTANT_WIN_ALREADY_PLAYED', 'This play was already used'),
  InstantWinExhausted: defineError(
    'INSTANT_WIN_EXHAUSTED',
    'The prize budget or stock changed; try again',
  ),
  InstantWinPlaysCapReached: defineError(
    'INSTANT_WIN_PLAYS_CAP_REACHED',
    'This game has reached its maximum number of plays',
  ),
  // Loyalty
  LoyaltyNotConfigured: defineError(
    'LOYALTY_NOT_CONFIGURED',
    'This business has no loyalty program yet',
  ),
  LoyaltyInactive: defineError('LOYALTY_INACTIVE', 'The loyalty program is paused'),
  LoyaltyProgramInvalid: defineError(
    'LOYALTY_PROGRAM_INVALID',
    'Check the earn, redeem and tier settings',
  ),
  PointsInsufficient: defineError('POINTS_INSUFFICIENT', 'Not enough points'),
  PointsBelowMinimum: defineError(
    'POINTS_BELOW_MINIMUM',
    'Redeem at least the minimum number of points',
  ),
  TierUnknown: defineError('TIER_UNKNOWN', 'Unknown loyalty tier'),
  // Referrals
  ReferralsDisabled: defineError('REFERRALS_DISABLED', 'Referrals are not enabled'),
  ReferralCodeNotFound: defineError('REFERRAL_CODE_NOT_FOUND', 'Referral code not found'),
  ReferralNotFound: defineError('REFERRAL_NOT_FOUND', 'Referral not found'),
  ReferralSelf: defineError('REFERRAL_SELF', 'You cannot refer yourself'),
  ReferralAlreadyReferred: defineError(
    'REFERRAL_ALREADY_REFERRED',
    'This customer was already referred',
  ),
  ReferralNotNewCustomer: defineError(
    'REFERRAL_NOT_NEW_CUSTOMER',
    'Referrals are for new customers only',
  ),
  ReferralLimitReached: defineError(
    'REFERRAL_LIMIT_REACHED',
    'This referral code has reached its limit',
  ),
  ReferralBlocked: defineError(
    'REFERRAL_BLOCKED',
    'This referral cannot be accepted; contact the business',
  ),
} as const;

export type EngagementErrorCode = (typeof EngagementErrors)[keyof typeof EngagementErrors]['code'];
