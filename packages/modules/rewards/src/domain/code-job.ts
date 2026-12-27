import { err, ok, type DomainError, type Money, type OrganizationId, type Result, type UserId } from '@pravah/kernel';
import { validateCodeSpec, type CodeSpec } from './codes';
import { RewardsErrors } from './errors';
import { type CampaignId, type CodeJobId, type CodeJobKind, type CodeJobStatus } from './types';

export const MAX_JOB_CODES = 100_000;
/** Codes per insert: small enough for one SQL call, large enough for 100k codes in 100 calls. */
export const JOB_CHUNK_SIZE = 1000;

/**
 * A bulk code generation job (SPEC: 100,000 codes as a background job with CSV export). Vouchers are
 * minted `generated` (unassigned, single-use); coupons are minted single-use with the campaign's rules.
 */
export interface CodeJobProps {
  readonly id: CodeJobId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly kind: CodeJobKind;
  readonly count: number;
  readonly generated: number;
  readonly status: CodeJobStatus;
  readonly prefix: string | null;
  readonly length: number;
  readonly voucherValue: Money | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly expiresAt: Date | null;
  readonly fileId: string | null;
  readonly error: string | null;
  readonly createdBy: UserId | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly completedAt: Date | null;
}

export interface NewCodeJob {
  readonly id: CodeJobId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly kind: CodeJobKind;
  readonly count: number;
  readonly spec: CodeSpec;
  readonly voucherValue: Money | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly expiresAt: Date | null;
  readonly now: Date;
  readonly actorId: UserId | null;
}

export function createCodeJob(input: NewCodeJob): Result<CodeJobProps, DomainError> {
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > MAX_JOB_CODES) {
    return err(RewardsErrors.CodeJobTooLarge({ max: MAX_JOB_CODES, count: input.count }));
  }
  const spec = validateCodeSpec(input.spec);
  if (!spec.ok) return spec;
  if (input.kind === 'voucher' && input.voucherValue === null && input.giftId === null) {
    return err(RewardsErrors.CodeInvalid({ reason: 'a voucher job needs a value or a gift' }));
  }
  if (input.voucherValue !== null && !input.voucherValue.isPositive()) {
    return err(RewardsErrors.CodeInvalid({ reason: 'the voucher value must be positive' }));
  }
  if (input.expiresAt !== null && input.expiresAt.getTime() <= input.now.getTime()) {
    return err(RewardsErrors.CodeInvalid({ reason: 'expiresAt must be in the future' }));
  }
  return ok({
    id: input.id,
    organizationId: input.organizationId,
    campaignId: input.campaignId,
    kind: input.kind,
    count: input.count,
    generated: 0,
    status: 'queued',
    prefix: input.spec.prefix,
    length: input.spec.length,
    voucherValue: input.kind === 'voucher' ? input.voucherValue : null,
    giftId: input.kind === 'voucher' ? input.giftId : null,
    tierKey: input.tierKey,
    expiresAt: input.expiresAt,
    fileId: null,
    error: null,
    createdBy: input.actorId,
    createdAt: input.now,
    updatedAt: input.now,
    completedAt: null,
  });
}

/** Codes still to mint in the next chunk. */
export function nextChunkSize(job: CodeJobProps): number {
  return Math.max(0, Math.min(JOB_CHUNK_SIZE, job.count - job.generated));
}
