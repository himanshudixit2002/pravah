import {
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { initialClaimStatus, type ClaimProps } from '../../domain/claim';
import { RewardsErrors } from '../../domain/errors';
import { type BlocklistKind } from '../../domain/ports';
import { scoreClaim } from '../../domain/risk';
import { daysBetween, localDate } from '../../domain/time';
import { REVIEW_THRESHOLD, type CampaignId, type ClaimMethod, type ImportedSaleId } from '../../domain/types';
import { DAY_BUCKETS, RECENT_BUCKETS, claimVelocityKeys, limitFor } from '../../domain/velocity';
import { type ClaimSubmissionDto } from '../../contracts/claims';
import { metaOf } from '../access';
import { type RewardsDeps } from '../deps';
import { toClaimDto } from '../dto';
import { ClaimEvaluator, grantIdsOf, type ClaimEvaluatorDeps } from '../evaluation/claim-evaluator';

export type IntakeDeps = ClaimEvaluatorDeps &
  Pick<RewardsDeps, 'claims' | 'velocity' | 'blocklist' | 'riskSignals' | 'evidence' | 'captcha' | 'claimants'>;

export interface IntakeRequest {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly customerId: CustomerId;
  readonly method: ClaimMethod;
  readonly campaignId: CampaignId | null;
  readonly invoiceId: string | null;
  readonly invoiceNumber: string | null;
  readonly invoiceAmount: Money | null;
  readonly invoiceDate: string | null;
  readonly fingerprint: string;
  readonly fileIds: readonly string[];
  readonly deviceId: string | null;
  readonly ip: string | null;
  /** QR signature verified, invoice matched, or an imported sale matched. */
  readonly verified: boolean;
  readonly importedSaleId: ImportedSaleId | null;
}

/** CAPTCHA on public claim forms (invoice number and upload routes). */
export async function verifyCaptcha(deps: Pick<RewardsDeps, 'captcha'>, token: string, ip: string | null): AsyncResult<void> {
  const outcome = await deps.captcha.verify(token, ip);
  if (!outcome.ok) return outcome;
  return outcome.value.success ? ok() : err(RewardsErrors.ClaimCaptchaFailed({ errors: outcome.value.errorCodes }));
}

/** The claimant's customer record at the business (claims need a linked customer). */
export async function claimantOf(
  deps: Pick<RewardsDeps, 'claimants'>,
  organizationId: OrganizationId,
  userId: UserId,
): AsyncResult<CustomerId> {
  const customer = await deps.claimants.customerFor(organizationId, userId);
  if (!customer.ok) return customer;
  return customer.value === null ? err(RewardsErrors.ClaimCustomerNotLinked({ organizationId })) : ok(customer.value);
}

/**
 * The anti-fraud funnel every claim route ends in: velocity (refused past the hard limits, scored below
 * them), blocklists (platform admin), duplicate fingerprints, invoice age and amount become an
 * explainable risk score; a verified, low-risk claim is auto-matched and rewarded at once, anything else
 * waits for review. `submit` re-checks duplicates and the hard limits atomically. Risky claims also raise
 * a platform risk signal (idempotent per claim).
 */
export async function intakeClaim(deps: IntakeDeps, request: IntakeRequest, ctx: ActorContext): AsyncResult<ClaimSubmissionDto> {
  const now = ctx.clock.now();
  const keys = claimVelocityKeys(request.customerId, request.deviceId, request.ip);
  const counts = new Map<string, number>();
  for (const key of keys) {
    const day = await deps.velocity.count(key.scope, key.key, now, DAY_BUCKETS);
    if (!day.ok) return day;
    if (day.value >= limitFor(key.scope, deps.config.velocityLimits)) {
      return err(RewardsErrors.ClaimVelocityExceeded({ scope: key.scope }));
    }
    counts.set(key.scope, day.value);
  }
  const recent = await deps.velocity.count('customer', request.customerId, now, RECENT_BUCKETS);
  if (!recent.ok) return recent;
  const candidates: { kind: BlocklistKind; value: string }[] = [{ kind: 'user', value: request.userId }];
  if (request.deviceId !== null) candidates.push({ kind: 'device', value: request.deviceId });
  if (request.ip !== null) candidates.push({ kind: 'ip', value: request.ip });
  const blocked = await deps.blocklist.match(candidates);
  if (!blocked.ok) return blocked;
  const seen = await deps.claims.fingerprintSeenElsewhere(request.organizationId, request.fingerprint, request.customerId);
  if (!seen.ok) return seen;
  const assessment = scoreClaim(
    {
      method: request.method,
      verified: request.verified,
      customerClaimsLastHour: recent.value,
      customerClaimsLastDay: counts.get('customer') ?? 0,
      deviceClaimsLastDay: counts.get('device') ?? null,
      ipClaimsLastDay: counts.get('ip') ?? null,
      blocklistHits: blocked.value.map((m) => ({ kind: m.kind, value: m.value })),
      fingerprintSeenElsewhere: seen.value,
      invoiceAgeDays:
        request.invoiceDate === null ? null : daysBetween(request.invoiceDate, localDate(now, deps.config.defaultTimezone)),
      amountMinor: request.invoiceAmount?.amount ?? null,
      deviceKnown: request.deviceId !== null,
    },
    deps.config.riskThresholds,
  );
  const status = initialClaimStatus(request.verified, assessment.score);
  const claim: ClaimProps = {
    id: deps.ids.next<'ClaimId'>(),
    organizationId: request.organizationId,
    customerId: request.customerId,
    userId: request.userId,
    campaignId: request.campaignId,
    method: request.method,
    invoiceId: request.invoiceId,
    invoiceNumber: request.invoiceNumber,
    invoiceAmount: request.invoiceAmount,
    invoiceDate: request.invoiceDate,
    fingerprint: request.fingerprint,
    fileIds: request.fileIds,
    status,
    riskScore: assessment.score,
    riskFactors: assessment.factors,
    reviewerId: null,
    decisionReason: null,
    submittedAt: now,
    decidedAt: status === 'auto_matched' ? now : null,
    deviceId: request.deviceId,
    ip: request.ip,
    importedSaleId: status === 'auto_matched' ? request.importedSaleId : null,
    version: 1,
  };
  const meta = metaOf(ctx);
  const stored = await deps.claims.submit(claim, deps.config.velocityLimits, meta);
  if (!stored.ok) return stored;
  if (assessment.score >= REVIEW_THRESHOLD) {
    const signal = await deps.riskSignals.record({
      organizationId: request.organizationId,
      kind: 'claim',
      subjectType: 'claim',
      subjectId: stored.value.id,
      customerId: request.customerId,
      score: assessment.score,
      details: { factors: assessment.factors.map((f) => f.key).join(','), method: request.method },
      source: 'rewards',
      dedupeKey: `claim:${stored.value.id}`,
    });
    if (!signal.ok) ctx.logger.warn('rewards.risk_signal_failed', { claimId: stored.value.id, code: signal.error.code });
  }
  if (request.fileIds.length > 0) {
    const attached = await deps.evidence.attach(request.fileIds, stored.value.id);
    if (!attached.ok) ctx.logger.warn('rewards.claim_files_not_attached', { claimId: stored.value.id, code: attached.error.code });
  }
  let rewardGrantIds: readonly string[] = [];
  if (stored.value.status === 'auto_matched') {
    const outcome = await new ClaimEvaluator(deps).evaluate(stored.value, meta);
    if (!outcome.ok) return outcome;
    rewardGrantIds = grantIdsOf(outcome.value);
  }
  return ok({
    claim: toClaimDto(stored.value),
    requiresReview: stored.value.status === 'under_review',
    rewardGrantIds: [...rewardGrantIds],
  });
}
