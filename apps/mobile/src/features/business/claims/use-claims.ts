import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { useRealtimeInvalidation } from '@/lib/realtime';
import { CLAIMS_TABLE, type ClaimDecisionInput } from '../data/gateways/rewards';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

/** New claims and decisions made on another device appear without a refresh (Realtime, RLS). */
export function useLiveClaims() {
  const { userId, organizationId } = useBusinessSession();
  const { rewards } = useBusinessServices();
  useRealtimeInvalidation(
    { table: CLAIMS_TABLE, filter: `organization_id=eq.${organizationId}` },
    businessKeys.rewards.claims(userId, organizationId),
    rewards !== null,
  );
}

/** Claims waiting for review, oldest first, page by page (rewards `ListClaimsQueue`). */
export function useClaimsQueue() {
  const { userId, organizationId, actorContext, can } = useBusinessSession();
  const { rewards } = useBusinessServices();
  return useInfiniteQuery({
    queryKey: [...businessKeys.rewards.claims(userId, organizationId), 'queue'],
    queryFn: ({ pageParam }) =>
      unwrapAsync(
        requireService(rewards, 'rewards').listClaimsQueue({ cursor: pageParam }, actorContext()),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: rewards !== null && can('claim.review'),
  });
}

export function useClaim(claimId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { rewards } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.rewards.claim(userId, organizationId, claimId),
    queryFn: () =>
      unwrapAsync(requireService(rewards, 'rewards').getClaim(claimId, actorContext())),
    enabled: rewards !== null,
    // Evidence URLs are signed and short-lived: never keep them in the persisted cache.
    meta: { persist: false },
  });
}

/** Approve, or reject with a reason (rewards `ReviewClaim`, `claim.review`). */
export function useDecideClaim(claimId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { rewards } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (decision: ClaimDecisionInput) =>
      unwrapAsync(
        requireService(rewards, 'rewards').decideClaim({ claimId, decision }, actorContext()),
      ),
    onSuccess: (claim) => {
      queryClient.setQueryData(businessKeys.rewards.claim(userId, organizationId, claimId), claim);
      void queryClient.invalidateQueries({
        queryKey: [...businessKeys.rewards.claims(userId, organizationId), 'queue'],
      });
    },
  });
}
