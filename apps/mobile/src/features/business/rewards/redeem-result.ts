import { Money } from '@pravah/kernel';
import { errorCodeOf, NETWORK_ERROR_CODE } from '@/lib/errors';
import {
  CODE_REJECTIONS,
  type CodeCheckDto,
  type CodeRejection,
  type RedeemOutcomeDto,
} from '../data/gateways/rewards';

/** Keys under `business.redeem.reasons.*`, one per thing the cashier is told. */
export type RedeemReasonKey =
  | 'notFound'
  | 'expired'
  | 'alreadyRedeemed'
  | 'notForCustomer'
  | 'campaignInactive'
  | 'minSpend'
  | 'branchNotEligible'
  | 'stacking'
  | 'dailyLimit'
  | 'network'
  | 'unexpected';

export interface RedeemView {
  readonly status: 'accepted' | 'rejected' | 'failed';
  readonly tone: 'success' | 'warning' | 'danger';
  /** The app haptic for the moment (`container.haptics.play`). */
  readonly haptic: 'scanAccepted' | 'scanRejected' | 'actionFailed';
  /** `business.redeem.reasons.*`; null for an accepted code. */
  readonly reasonKey: RedeemReasonKey | null;
  /** Interpolation for the reason (the minimum spend, formatted). */
  readonly params: Readonly<Record<string, string>>;
  /** Trying the same request again may work (connection problems), unlike a refusal. */
  readonly retryable: boolean;
}

const REASON_KEYS: Readonly<Record<CodeRejection, RedeemReasonKey>> = {
  CODE_NOT_FOUND: 'notFound',
  EXPIRED: 'expired',
  ALREADY_REDEEMED: 'alreadyRedeemed',
  NOT_FOR_CUSTOMER: 'notForCustomer',
  CAMPAIGN_INACTIVE: 'campaignInactive',
  MIN_SPEND_NOT_MET: 'minSpend',
  BRANCH_NOT_ELIGIBLE: 'branchNotEligible',
  STACKING_NOT_ALLOWED: 'stacking',
  DAILY_LIMIT_REACHED: 'dailyLimit',
};

/** A code that does not exist or was already used may be a forged or shared QR: red, not amber. */
const DANGER_REASONS = new Set<CodeRejection>(['CODE_NOT_FOUND', 'ALREADY_REDEEMED']);

const ACCEPTED: RedeemView = {
  status: 'accepted',
  tone: 'success',
  haptic: 'scanAccepted',
  reasonKey: null,
  params: {},
  retryable: false,
};

function isRejection(code: string): code is CodeRejection {
  return (CODE_REJECTIONS as readonly string[]).includes(code);
}

function rejected(
  reason: CodeRejection,
  params: Readonly<Record<string, string>> = {},
): RedeemView {
  return {
    status: 'rejected',
    tone: DANGER_REASONS.has(reason) ? 'danger' : 'warning',
    haptic: 'scanRejected',
    reasonKey: REASON_KEYS[reason],
    params,
    retryable: false,
  };
}

/** A `ValidateCode` answer (at the counter or before an in-store redemption). */
export function viewOfCheck(check: CodeCheckDto, locale: string): RedeemView {
  if (check.valid) return ACCEPTED;
  const params =
    check.reason === 'MIN_SPEND_NOT_MET' && check.minimumSpend !== null
      ? { amount: Money.fromJSON(check.minimumSpend).format({ locale }) }
      : {};
  return rejected(check.reason, params);
}

/** A `RedeemVoucher` answer: redeemed, or refused with rewards' reason. */
export function viewOfRedeem(outcome: RedeemOutcomeDto): RedeemView {
  return outcome.redeemed ? ACCEPTED : rejected(outcome.reason);
}

/**
 * A failed call. The redemption SQL raises rewards' reasons as error codes (a second redemption
 * racing the first meets `ALREADY_REDEEMED` there), so those read exactly like a refusal; a lost
 * connection can be retried; anything else is unexpected.
 */
export function viewOfFailure(error: unknown): RedeemView {
  const code = errorCodeOf(error);
  if (isRejection(code)) return rejected(code);
  const network = code === NETWORK_ERROR_CODE;
  return {
    status: 'failed',
    tone: 'danger',
    haptic: 'actionFailed',
    reasonKey: network ? 'network' : 'unexpected',
    params: {},
    retryable: true,
  };
}
