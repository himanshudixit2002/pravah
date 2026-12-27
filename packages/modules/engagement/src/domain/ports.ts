import {
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { type EntrantDeclaration } from './draw/compliance';
import { type Draw, type DrawResultRow } from './draw/draw';
import { type DrawStatus } from './draw/draw-status';
import { type DrawEntryProps } from './draw/entry';
import { type DrawProof, type PublishedCommitments } from './draw/proof';
import {
  type CampaignId,
  type DrawEntryId,
  type DrawId,
  type FileId,
  type InstantWinPlayId,
  type InvoiceId,
  type LedgerEntryId,
  type PrizeId,
  type ReferralId,
  type WinnerId,
} from './ids';
import { type InstantWinConfigProps } from './instant-win/config';
import { type InstantWinOutcome, type OutcomeRolls } from './instant-win/decide-outcome';
import { type InstantWinPlay } from './instant-win/play';
import { type LoyaltyAccount } from './loyalty/account';
import { type PointsLedgerEntry } from './loyalty/ledger';
import { type LoyaltyProgramProps, type VoidPolicy } from './loyalty/program';
import { type Prize } from './prize';
import {
  type DrawPublicView,
  type MyEntryView,
  type MyLoyaltyView,
  type MyPlayView,
  type MyWinningView,
  type UserPageQuery,
  type WallEntry,
  type WallQuery,
} from './read-models';
import { type FraudFlag } from './referral/fraud';
import { type Referral, type ReferralCodeProps, type ReferralStatus } from './referral/referral';
import { type Winner, type WinnerStatus } from './winner';

// -------------------------------------------------------------------------------------------------
// Prizes
// -------------------------------------------------------------------------------------------------

export interface PrizeListQuery {
  readonly organizationId: OrganizationId;
  readonly includeInactive: boolean;
  readonly page: PageRequest;
}

export interface PrizeRepository {
  insert(prize: Prize): AsyncResult<void>;
  findById(organizationId: OrganizationId, id: PrizeId): AsyncResult<Prize | null>;
  findByIds(organizationId: OrganizationId, ids: readonly PrizeId[]): AsyncResult<Prize[]>;
  /** Catalog fields under optimistic concurrency (`CONFLICT` on a stale version); stock is untouched. */
  save(prize: Prize, expectedVersion: number): AsyncResult<Prize>;
  /** Atomic stock change under a row lock (`engagement_adjust_prize_stock`); never below zero. */
  adjustStock(
    organizationId: OrganizationId,
    id: PrizeId,
    delta: number,
    reason: string,
  ): AsyncResult<Prize>;
  list(query: PrizeListQuery): AsyncResult<Page<Prize>>;
}

// -------------------------------------------------------------------------------------------------
// Draws
// -------------------------------------------------------------------------------------------------

export interface DrawListQuery {
  readonly organizationId: OrganizationId;
  readonly status?: DrawStatus | undefined;
  readonly campaignId?: CampaignId | undefined;
  readonly page: PageRequest;
}

/** An entry taking part in a running draw. */
export interface DrawParticipant {
  readonly entryId: DrawEntryId;
  readonly customerId: CustomerId;
  readonly participantKey: string;
  readonly weight: number;
}

export interface ExcludedParticipant extends DrawParticipant {
  readonly reason: string;
}

/** Who takes part, frozen when the draw starts (exclusions decided then never change). */
export interface DrawRunState {
  readonly participants: readonly DrawParticipant[];
  readonly excluded: readonly ExcludedParticipant[];
}

export interface DrawCompletion {
  readonly seed: string;
  readonly proof: DrawProof;
  readonly results: readonly DrawResultRow[];
  /** The announced winners (not alternates), with their claim deadlines. */
  readonly winners: readonly Winner[];
}

/**
 * Draws and their lifecycle writes. `schedule` stores the server seed (server-only); `commit` assigns
 * the listed entries and re-checks the entry list hash in SQL; `start` freezes participants and is
 * idempotent; `complete` re-validates seed, entropy and hashes before storing results atomically.
 */
export interface DrawRepository {
  insert(draw: Draw): AsyncResult<void>;
  findById(organizationId: OrganizationId, id: DrawId): AsyncResult<Draw | null>;
  save(draw: Draw, expectedVersion: number): AsyncResult<Draw>;
  schedule(draw: Draw, seed: string, expectedVersion: number): AsyncResult<Draw>;
  commit(draw: Draw, entryIds: readonly DrawEntryId[], expectedVersion: number): AsyncResult<Draw>;
  start(
    draw: Draw,
    voidedInvoiceIds: readonly InvoiceId[],
    expectedVersion: number,
  ): AsyncResult<{ readonly draw: Draw; readonly state: DrawRunState }>;
  complete(draw: Draw, completion: DrawCompletion): AsyncResult<Draw>;
  cancel(draw: Draw, expectedVersion: number): AsyncResult<Draw>;
  list(query: DrawListQuery): AsyncResult<Page<Draw>>;
  /** Worker: scheduled draws whose entries closed, due committed draws, running draws to resume. */
  listDue(now: Date, limit: number): AsyncResult<Draw[]>;
  results(organizationId: OrganizationId, drawId: DrawId): AsyncResult<DrawResultRow[]>;
}

/** Server-only access to draw seeds: revealed for a running or completed draw, never earlier. */
export interface DrawSecretVault {
  reveal(drawId: DrawId): AsyncResult<string>;
}

// -------------------------------------------------------------------------------------------------
// Entries
// -------------------------------------------------------------------------------------------------

export interface NewGrantEntry {
  readonly id: DrawEntryId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  /** The draw the campaign rule named, if any; ignored unless it still accepts entries. */
  readonly requestedDrawId: DrawId | null;
  readonly customerId: CustomerId;
  readonly weight: number;
  readonly sourceRef: string;
  readonly sourceInvoiceId: InvoiceId | null;
  readonly now: Date;
}

export interface NewFreeEntry {
  readonly id: DrawEntryId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly drawId: DrawId;
  readonly customerId: CustomerId;
  readonly userId: UserId;
  readonly declaration: EntrantDeclaration;
  readonly now: Date;
}

export interface DrawEntryRepository {
  /** Idempotent on `sourceRef`; resolves merged customers to their survivor. Returns the stored row. */
  addFromGrant(entry: NewGrantEntry): AsyncResult<DrawEntryProps>;
  /** One free entry per customer per draw (`FREE_ENTRY_DUPLICATE`), only while entries are open. */
  addFreeEntry(entry: NewFreeEntry): AsyncResult<DrawEntryProps>;
  /** Eligible entries attached to the draw or unassigned in its campaign, created before `asOf`. */
  commitCandidates(draw: Draw, asOf: Date): AsyncResult<DrawEntryProps[]>;
  /** Marks eligible entries of a voided invoice ineligible; entries of started draws stay frozen. */
  markInvoiceVoided(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<number>;
  /** Distinct source invoices of the eligible entries a draw committed (draw-time re-check). */
  invoiceIdsForDraw(organizationId: OrganizationId, drawId: DrawId): AsyncResult<InvoiceId[]>;
}

// -------------------------------------------------------------------------------------------------
// Winners
// -------------------------------------------------------------------------------------------------

export interface WinnerListQuery {
  readonly organizationId: OrganizationId;
  readonly drawId?: DrawId | undefined;
  readonly status?: WinnerStatus | undefined;
  readonly page: PageRequest;
}

/** The next alternate of a forfeited draw winner's tier: its reserved winner id and customer. */
export interface AlternateCandidate {
  readonly winnerId: WinnerId;
  readonly customerId: CustomerId;
  readonly rank: number;
}

export interface WinnerForfeit {
  readonly forfeited: Winner;
  readonly replacement: Winner | null;
  readonly reason: 'deadline' | 'disqualified';
}

export interface WinnerRepository {
  /** RLS decides: members see their organization's winners, a customer their own. */
  findById(id: WinnerId): AsyncResult<Winner | null>;
  claim(winner: Winner, expectedVersion: number): AsyncResult<Winner>;
  verify(winner: Winner, expectedVersion: number): AsyncResult<Winner>;
  startFulfilment(winner: Winner, expectedVersion: number): AsyncResult<Winner>;
  markDelivered(winner: Winner, expectedVersion: number): AsyncResult<Winner>;
  setPublicity(winner: Winner, expectedVersion: number): AsyncResult<Winner>;
  /** The lowest-ranked unpromoted alternate of the winner's draw tier. */
  nextAlternate(winner: Winner): AsyncResult<AlternateCandidate | null>;
  /** Forfeits and promotes atomically; with no replacement the prize unit returns to stock. */
  forfeit(forfeit: WinnerForfeit, expectedVersion: number): AsyncResult<WinnerForfeit>;
  listExpired(now: Date, limit: number): AsyncResult<Winner[]>;
  list(query: WinnerListQuery): AsyncResult<Page<Winner>>;
}

// -------------------------------------------------------------------------------------------------
// Instant win
// -------------------------------------------------------------------------------------------------

export interface PlayDecision {
  readonly configVersion: number;
  readonly rolls: OutcomeRolls;
  readonly outcome: InstantWinOutcome;
  readonly winner: Winner | null;
}

/** Everything an outcome depends on, read server-side at play time. */
export interface PlayState {
  readonly config: InstantWinConfigProps;
  readonly prizes: readonly Prize[];
}

export interface InstantWinRepository {
  findConfig(
    organizationId: OrganizationId,
    campaignId: CampaignId,
  ): AsyncResult<InstantWinConfigProps | null>;
  /** Server-only: the configuration plus the stock and value of its prizes. */
  playState(organizationId: OrganizationId, campaignId: CampaignId): AsyncResult<PlayState | null>;
  /** `expectedVersion` 0 creates; otherwise optimistic concurrency. */
  saveConfig(
    config: InstantWinConfigProps,
    expectedVersion: number,
  ): AsyncResult<InstantWinConfigProps>;
  /** Idempotent on the grant reference. */
  grantPlay(play: InstantWinPlay): AsyncResult<InstantWinPlay>;
  findPlay(id: InstantWinPlayId): AsyncResult<InstantWinPlay | null>;
  /**
   * Stores the outcome under row locks on the config, the play and the prize (server-only): rejects a
   * second play, a stale config, an outcome the rolls do not give, and a win the budget, plays cap or
   * stock cannot cover any more (`INSTANT_WIN_EXHAUSTED`, the caller re-decides).
   */
  recordPlay(play: InstantWinPlay, decision: PlayDecision): AsyncResult<InstantWinPlay>;
}

// -------------------------------------------------------------------------------------------------
// Loyalty
// -------------------------------------------------------------------------------------------------

export interface LoyaltyProgramRepository {
  find(organizationId: OrganizationId): AsyncResult<LoyaltyProgramProps | null>;
  /** `expectedVersion` 0 creates. */
  save(program: LoyaltyProgramProps, expectedVersion: number): AsyncResult<LoyaltyProgramProps>;
}

export interface EarnCommand {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly entryId: LedgerEntryId;
  readonly points: number;
  readonly sourceType: string;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: InvoiceId | null;
  readonly campaignId: CampaignId | null;
  readonly expiresAt: Date | null;
  readonly details: Readonly<Record<string, unknown>>;
  /**
   * For invoice earns: the invoice multiplier the points were computed with. The write refuses with
   * `CONFLICT` when a larger one was recorded meanwhile (the caller recomputes), which closes the race
   * with a multiplier grant handled at the same moment.
   */
  readonly expectedMultiplierBp?: number | null | undefined;
  readonly now: Date;
}

/** A campaign took back reward points it granted (`RewardRevoked`). */
export interface RevokeRewardCommand {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly campaignId: CampaignId;
  readonly sourceInvoiceId: InvoiceId | null;
  /** The points granted; `null` matches any amount. */
  readonly points: number | null;
  readonly policy: VoidPolicy;
  readonly now: Date;
}

export interface RedeemCommand {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly entryId: LedgerEntryId;
  readonly points: number;
  readonly invoiceId: InvoiceId | null;
  readonly reference: string | null;
  readonly idempotencyKey: string | null;
  readonly now: Date;
}

/** The result of a points unit of work; `account` carries the domain events in memory. */
export interface LedgerWrite {
  readonly entries: readonly PointsLedgerEntry[];
  readonly account: LoyaltyAccount | null;
  /** The same source (or idempotency key) was already applied: nothing changed. */
  readonly replayed: boolean;
}

export interface LedgerQuery {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly page: PageRequest;
}

/**
 * Points units of work. Each locks the account row(s), moves lots FIFO, writes immutable ledger rows
 * with running balances, re-evaluates the tier and appends events (SQL functions in production).
 */
export interface LoyaltyAccountRepository {
  find(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<LoyaltyAccount | null>;
  /** Idempotent on `(sourceType, sourceId)`; resolves merged customers to their survivor. */
  earn(command: EarnCommand): AsyncResult<LedgerWrite>;
  /** `POINTS_INSUFFICIENT`, `POINTS_BELOW_MINIMUM`, `LOYALTY_INACTIVE`; idempotent on the key. */
  redeem(command: RedeemCommand): AsyncResult<LedgerWrite>;
  /** Reverses one matching reward credit not yet reversed; `replayed` when none is left. */
  reverseRewardCredit(command: RevokeRewardCommand): AsyncResult<LedgerWrite>;
  /** Reverses every base-earn credit of the invoice not yet reversed, per the policy. */
  reverseInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
    policy: VoidPolicy,
    now: Date,
  ): AsyncResult<LedgerWrite[]>;
  /** Expires every lot past its date, oldest first. */
  expireDue(now: Date, limit: number): AsyncResult<LedgerWrite[]>;
  upgradeTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    tierKey: string,
    now: Date,
  ): AsyncResult<LedgerWrite>;
  /** Re-evaluates a customer's tier against the current program tiers. */
  evaluateTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    now: Date,
  ): AsyncResult<LedgerWrite>;
  /** The invoice's base earn entry (for late multiplier bonuses). */
  invoiceEarnEntry(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PointsLedgerEntry | null>;
  /** Records a reward's multiplier for an invoice (idempotent on the grant); returns the largest one. */
  addMultiplier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    invoiceId: InvoiceId,
    multiplierBp: number,
    grantRef: string,
  ): AsyncResult<{ readonly maxBp: number; readonly inserted: boolean }>;
  /** Largest multiplier recorded for an invoice, or `null`. */
  invoiceMultiplier(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<number | null>;
  /** Largest multiplier already paid out as bonus entries for an invoice (10 000 when none). */
  appliedMultiplier(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<number>;
  ledger(query: LedgerQuery): AsyncResult<Page<PointsLedgerEntry>>;
}

// -------------------------------------------------------------------------------------------------
// Referrals
// -------------------------------------------------------------------------------------------------

export interface ReferralListQuery {
  readonly organizationId: OrganizationId;
  readonly status?: ReferralStatus | undefined;
  readonly page: PageRequest;
}

export interface ReferralRepository {
  findCodeForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<ReferralCodeProps | null>;
  /** Codes are unique platform-wide; resolves merged referrers to their survivor. */
  findCode(code: string): AsyncResult<ReferralCodeProps | null>;
  /** `REFERRAL_CODE_TAKEN`-style conflict (`CONFLICT`) when the code exists: generate another. */
  insertCode(code: ReferralCodeProps): AsyncResult<ReferralCodeProps>;
  findById(organizationId: OrganizationId, id: ReferralId): AsyncResult<Referral | null>;
  findForReferred(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<Referral | null>;
  countDeviceReferrals(
    organizationId: OrganizationId,
    deviceId: string,
    since: Date,
  ): AsyncResult<number>;
  countForReferrer(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number>;
  /** Server-only (fraud checks ran first); `REFERRAL_ALREADY_REFERRED` on a second referral. */
  insert(referral: Referral): AsyncResult<Referral>;
  qualify(referral: Referral): AsyncResult<Referral>;
  reject(referral: Referral): AsyncResult<Referral>;
  markRewarded(referral: Referral): AsyncResult<Referral>;
  list(query: ReferralListQuery): AsyncResult<Page<Referral>>;
}

// -------------------------------------------------------------------------------------------------
// Customer merges (ADR-0075)
// -------------------------------------------------------------------------------------------------

export interface MergeFoldReport {
  /** Loyalty accounts of merged customers folded into the survivor's. */
  readonly accountsFolded: number;
  readonly ledgerEntries: readonly PointsLedgerEntry[];
  /** Plain references moved to the survivor (entries, results, winners, plays, free entries, codes). */
  readonly rowsRepointed: number;
  /** Referrals that became self-referrals through the merge and were rejected. */
  readonly referralsRejected: number;
  /** The survivor's account, carrying a tier change event in memory. */
  readonly account: LoyaltyAccount | null;
}

/**
 * Folds the per-customer rows of merged customers into the survivor in one transaction: loyalty
 * accounts (transfer entries, lots with their expiry, lifetime points, tier) and the plain references
 * `customers_merge` does not know about. Idempotent: a second delivery finds nothing left to move.
 */
export interface CustomerMergeFolder {
  foldCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
    now: Date,
  ): AsyncResult<MergeFoldReport>;
}

// -------------------------------------------------------------------------------------------------
// Read models (public and customer-facing)
// -------------------------------------------------------------------------------------------------

export interface EngagementReadModel {
  /** Public fields of a non-draft draw (`engagement_draw_public`); `null` for drafts and unknown ids. */
  drawPublic(drawId: DrawId): AsyncResult<DrawPublicView | null>;
  /** The published proof of a completed draw plus the commitments recorded before it ran. */
  drawProof(
    drawId: DrawId,
  ): AsyncResult<{ readonly proof: DrawProof; readonly published: PublishedCommitments } | null>;
  winnersWall(query: WallQuery): AsyncResult<Page<WallEntry>>;
  myEntries(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyEntryView>>;
  myPlays(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyPlayView>>;
  myWinnings(userId: UserId, page: UserPageQuery): AsyncResult<Page<MyWinningView>>;
  myLoyalty(userId: UserId, organizationId: OrganizationId): AsyncResult<MyLoyaltyView | null>;
}

// -------------------------------------------------------------------------------------------------
// Gateways
// -------------------------------------------------------------------------------------------------

/** What engagement needs to know about a customer of a business (customers module behind it). */
export interface CustomerProfileView {
  readonly customerId: CustomerId;
  readonly organizationId: OrganizationId;
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly userId: UserId | null;
  readonly active: boolean;
}

export interface CustomerDirectory {
  /** The active customer row the platform user is linked to in the organization. */
  customerForUser(organizationId: OrganizationId, userId: UserId): AsyncResult<CustomerId | null>;
  profile(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<CustomerProfileView | null>;
  /** Purchases so far (customers' stats), for "new customer" referral checks. */
  visitCount(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number>;
}

/** CAPTCHA on the free entry form; the same shape as rewards' `CaptchaVerifier`. */
export interface CaptchaVerifier {
  verify(token: string, remoteIp: string | null): AsyncResult<boolean>;
}

/**
 * The public entropy mixed into a draw. The default reads the value announced in advance (a string the
 * organiser set, or the ISO date of the draw).
 * TODO(later-public-entropy-beacon): a NIST randomness beacon or block-hash source, unknown until the
 * draw time, so not even the platform can know the outcome when the seed is committed.
 */
export interface PublicEntropySource {
  valueFor(draw: Draw): AsyncResult<string>;
}

/** Publishes a completed draw's proof beyond `draw_proofs` (a downloadable file); returns the file id. */
export interface DrawProofPublisher {
  publish(organizationId: OrganizationId, proof: DrawProof): AsyncResult<FileId | null>;
}

/** Points → money for the loyalty liability (accounting reads the value from event payloads). */
export interface LoyaltyAccountingValueSource {
  valueOf(program: LoyaltyProgramProps, points: number): Money;
}

/** Sales' view of invoice status for the draw-time eligibility re-check. */
export interface InvoiceEligibility {
  voidedAmong(
    organizationId: OrganizationId,
    invoiceIds: readonly InvoiceId[],
  ): AsyncResult<ReadonlySet<InvoiceId>>;
}

/** Suspicious referrals go to platform-admin's risk queue (`RiskSignalSink`). */
export interface EngagementRiskSignal {
  readonly organizationId: OrganizationId;
  readonly kind: 'referral' | 'redemption';
  readonly subjectType: string;
  readonly subjectId: string;
  readonly customerId: CustomerId | null;
  readonly score: number;
  readonly details: Readonly<Record<string, unknown>>;
  readonly dedupeKey: string;
}

export interface RiskSignalSink {
  record(signal: EngagementRiskSignal): AsyncResult<void>;
}

/** Platform-admin's blocklists (`BlocklistLookup`): phone, email and device. */
export interface BlocklistLookup {
  isBlocked(kind: 'phone' | 'email' | 'device', value: string): AsyncResult<boolean>;
}

/** Re-export so adapters can name the flags they persist. */
export type { FraudFlag };
