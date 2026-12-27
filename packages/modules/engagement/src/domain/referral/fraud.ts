import { type CustomerId } from '@pravah/kernel';
import { type ReferralSettings } from '../loyalty/program';

/** Why a referral looks abusive (stored in `referrals.fraud_flags`). */
export const FRAUD_FLAGS = [
  'self_referral_customer',
  'self_referral_phone',
  'self_referral_email',
  'self_referral_device',
  'device_blocklisted',
  'contact_blocklisted',
  'device_reuse',
  'not_new_customer',
  'referrer_limit',
] as const;
export type FraudFlag = (typeof FRAUD_FLAGS)[number];

export interface ReferralParty {
  readonly customerId: CustomerId;
  readonly phone: string | null;
  readonly email: string | null;
}

export interface ReferralFraudFacts {
  readonly referrer: ReferralParty & { readonly deviceId: string | null };
  readonly referred: ReferralParty & { readonly deviceId: string | null };
  /** Purchases the referred customer made before applying the code. */
  readonly referredVisitCount: number;
  /** Other referrals applied from the referred device inside the velocity window. */
  readonly deviceReferralsInWindow: number;
  /** Referrals already made with this code (not rejected). */
  readonly referrerReferralCount: number;
  readonly blocklisted: { readonly device: boolean; readonly contact: boolean };
  readonly settings: ReferralSettings;
}

export interface FraudAssessment {
  readonly flags: readonly FraudFlag[];
  /** Any flag rejects the referral; the score goes to platform-admin's risk queue. */
  readonly blocked: boolean;
  /** 0-100, the most serious flag. */
  readonly score: number;
}

const SCORES: Readonly<Record<FraudFlag, number>> = {
  self_referral_customer: 100,
  self_referral_phone: 95,
  self_referral_email: 95,
  self_referral_device: 90,
  device_blocklisted: 85,
  contact_blocklisted: 85,
  device_reuse: 70,
  not_new_customer: 40,
  referrer_limit: 30,
};

const sameText = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

type Party = ReferralParty & { readonly deviceId: string | null };

/** Self-referral by customer, phone, email or device, and blocklisted device or contact. */
export function identityFlags(
  referrer: Party,
  referred: Party,
  blocklisted: ReferralFraudFacts['blocklisted'],
): FraudFlag[] {
  const flags: FraudFlag[] = [];
  if (referrer.customerId === referred.customerId) flags.push('self_referral_customer');
  if (sameText(referrer.phone, referred.phone)) flags.push('self_referral_phone');
  if (sameText(referrer.email, referred.email)) flags.push('self_referral_email');
  if (sameText(referrer.deviceId, referred.deviceId)) flags.push('self_referral_device');
  if (blocklisted.device) flags.push('device_blocklisted');
  if (blocklisted.contact) flags.push('contact_blocklisted');
  return flags;
}

/** Blocked when any flag is raised; the score is the most serious flag's. */
export function assessFlags(flags: readonly FraudFlag[]): FraudAssessment {
  return {
    flags: [...flags],
    blocked: flags.length > 0,
    score: flags.reduce((max, flag) => Math.max(max, SCORES[flag]), 0),
  };
}

/**
 * Referral fraud rules at apply time: the identity rules, plus one device referring too often
 * (velocity), a referred customer who already bought, and a referrer over the program's limit.
 */
export function assessReferral(f: ReferralFraudFacts): FraudAssessment {
  const flags = identityFlags(f.referrer, f.referred, f.blocklisted);
  if (f.referred.deviceId !== null && f.deviceReferralsInWindow >= f.settings.deviceReuseLimit) {
    flags.push('device_reuse');
  }
  if (f.referredVisitCount > 0) flags.push('not_new_customer');
  if (
    f.settings.maxReferralsPerReferrer !== null &&
    f.referrerReferralCount >= f.settings.maxReferralsPerReferrer
  ) {
    flags.push('referrer_limit');
  }
  return assessFlags(flags);
}

/** True when the flags describe abuse worth a platform risk signal (not just an ineligible customer). */
export function isSuspicious(flags: readonly FraudFlag[]): boolean {
  return flags.some((f) => f !== 'not_new_customer' && f !== 'referrer_limit');
}
