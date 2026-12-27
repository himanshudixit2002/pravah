import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CustomerProfileView } from '../domain/ports';
import { isSuspicious, type FraudAssessment } from '../domain/referral/fraud';
import { type Referral } from '../domain/referral/referral';
import { type EngagementDeps } from './deps';

/** Asks platform-admin's blocklists about the referred device and contacts. */
export async function blocklistFacts(
  deps: Pick<EngagementDeps, 'blocklist'>,
  deviceId: string | null,
  referred: CustomerProfileView,
): AsyncResult<{ readonly device: boolean; readonly contact: boolean }> {
  let device = false;
  if (deviceId !== null) {
    const r = await deps.blocklist.isBlocked('device', deviceId);
    if (!r.ok) return r;
    device = r.value;
  }
  let contact = false;
  if (referred.phone !== null) {
    const r = await deps.blocklist.isBlocked('phone', referred.phone);
    if (!r.ok) return r;
    contact = r.value;
  }
  if (!contact && referred.email !== null) {
    const r = await deps.blocklist.isBlocked('email', referred.email);
    if (!r.ok) return r;
    contact = r.value;
  }
  return ok({ device, contact });
}

/**
 * Suspicious referrals (self-referral, blocklists, device reuse) go to platform-admin's risk queue.
 * Best effort: the referral is already rejected and stored; a failed signal is logged, never fatal.
 */
export async function reportReferralRisk(
  deps: Pick<EngagementDeps, 'riskSignals' | 'logger'>,
  organizationId: OrganizationId,
  referral: Referral,
  assessment: FraudAssessment,
): Promise<void> {
  if (!assessment.blocked || !isSuspicious(assessment.flags)) return;
  const recorded = await deps.riskSignals.record({
    organizationId,
    kind: 'referral',
    subjectType: 'referral',
    subjectId: referral.id,
    customerId: referral.referredCustomerId,
    score: assessment.score,
    details: { flags: [...assessment.flags], referrerCustomerId: referral.referrerCustomerId },
    dedupeKey: `referral:${referral.id}`,
  });
  if (!recorded.ok) {
    deps.logger.warn('referral risk signal not recorded', {
      referralId: referral.id,
      code: recorded.error.code,
    });
  }
}
