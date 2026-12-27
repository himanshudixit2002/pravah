import {
  type InboxPageDto,
  type PreferenceDto,
  type PreferencesDto,
  type UnreadCountDto,
} from '@pravah/notifications';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useContainer } from '@/providers/ContainerProvider';
import { customerKeys } from '../data/query-keys';
import { useViewer } from '../shared/use-viewer';

export type InboxFilter = 'all' | 'unread';

const PAGE_SIZE = 30;

/** The in-app inbox, newest first, in keyset pages; refreshed whenever a push arrives. */
export function useInbox(filter: InboxFilter) {
  const container = useContainer();
  const viewer = useViewer();
  return useInfiniteQuery<
    InboxPageDto,
    Error,
    InfiniteData<InboxPageDto, string | null>,
    QueryKey,
    string | null
  >({
    queryKey: customerKeys.notifications.inbox(viewer.key, filter),
    queryFn: ({ pageParam }) =>
      unwrapAsync(
        container.notifications.listInbox.execute(
          {
            limit: PAGE_SIZE,
            ...(pageParam === null ? {} : { cursor: pageParam }),
            ...(filter === 'unread' ? { unreadOnly: true } : {}),
          },
          viewer.actor(),
        ),
      ),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: viewer.signedIn,
  });
}

export function useUnreadCount(): UseQueryResult<UnreadCountDto> {
  const container = useContainer();
  const viewer = useViewer();
  return useQuery({
    queryKey: customerKeys.notifications.unread(viewer.key),
    queryFn: () => unwrapAsync(container.notifications.unreadCount.execute({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

/** Marks rows read (one tapped row, or everything); every inbox view refreshes afterwards. */
export function useMarkRead() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
  const markOne = useMutation({
    mutationFn: (id: string) =>
      unwrapAsync(container.notifications.markRead.execute({ ids: [id] }, viewer.actor())),
    onSettled: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => unwrapAsync(container.notifications.markAllRead.execute({}, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
    },
    onSettled: refresh,
  });
  return { markOne, markAll };
}

export function usePreferences(): UseQueryResult<PreferencesDto> {
  const container = useContainer();
  const viewer = useViewer();
  return useQuery({
    queryKey: customerKeys.notifications.preferences(viewer.key),
    queryFn: () => unwrapAsync(container.notifications.getPreferences.execute({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useUpdatePreferences() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preferences: readonly PreferenceDto[]) =>
      unwrapAsync(
        container.notifications.updatePreferences.execute(
          { preferences: [...preferences] },
          viewer.actor(),
        ),
      ),
    onSuccess: (saved) => {
      container.haptics.play('actionConfirmed');
      queryClient.setQueryData(customerKeys.notifications.preferences(viewer.key), saved);
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}
