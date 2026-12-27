import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { type ComposeAnnouncementInput } from '../data/gateways/announcements';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

export function useAnnouncements() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { announcements } = useBusinessServices();
  return useInfiniteQuery({
    queryKey: businessKeys.announcements.all(userId, organizationId),
    queryFn: ({ pageParam }) =>
      unwrapAsync(
        requireService(announcements, 'marketplace').list({ cursor: pageParam }, actorContext()),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: announcements !== null,
  });
}

export function usePublishAnnouncement() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { announcements } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ComposeAnnouncementInput) =>
      unwrapAsync(requireService(announcements, 'marketplace').publish(input, actorContext())),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: businessKeys.announcements.all(userId, organizationId),
      });
    },
  });
}

/** CRM segments for a targeted announcement (customers `ListSegments`). */
export function useSegments(enabled: boolean) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { customers } = useBusinessServices();
  return useQuery({
    queryKey: [...businessKeys.customers.all(userId, organizationId), 'segments'],
    queryFn: () =>
      unwrapAsync(
        requireService(customers, 'customers').queries.listSegments.execute({}, actorContext()),
      ),
    enabled: enabled && customers !== null,
  });
}
