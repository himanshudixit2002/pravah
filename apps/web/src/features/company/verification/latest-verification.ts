import 'server-only';
import { asId } from '@pravah/kernel';
import { toVerificationDto, type VerificationRequestDto } from '@pravah/organizations';
import { getContainer } from '@/server/container';
import { QueryFailedError } from '@/server/query';

/**
 * The organization's pending verification request, through the container's read port (the
 * organizations module has no query for it yet), read with the member's own session.
 */
export async function latestVerificationRequest(
  organizationId: string,
): Promise<VerificationRequestDto | null> {
  const { organizationRequests } = await getContainer();
  const pending = await organizationRequests.verifications.findPending(
    asId<'OrganizationId'>(organizationId),
  );
  if (!pending.ok) throw new QueryFailedError(pending.error.code);
  return pending.value ? toVerificationDto(pending.value) : null;
}
