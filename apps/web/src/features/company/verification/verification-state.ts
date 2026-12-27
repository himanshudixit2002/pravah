import { type VerificationRequestDto } from '@pravah/organizations';

export type VerificationState = 'verified' | 'pending' | 'rejected' | 'none';

/** Verified wins; otherwise the latest request decides (pending, or rejected with a reason). */
export function verificationState(
  verifiedAt: string | null,
  latest: Pick<VerificationRequestDto, 'status'> | null,
): VerificationState {
  if (verifiedAt) return 'verified';
  if (latest?.status === 'pending') return 'pending';
  if (latest?.status === 'rejected') return 'rejected';
  return 'none';
}
