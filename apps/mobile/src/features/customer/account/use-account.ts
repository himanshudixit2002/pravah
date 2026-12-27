import {
  type DataExportJobDto,
  type ProfileDto,
  type SessionDto,
  type UpdateProfileInput,
} from '@pravah/identity-access';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { useAuth } from '@/providers/AuthProvider';
import { useContainer } from '@/providers/ContainerProvider';
import { customerKeys } from '../data/query-keys';
import { useViewer } from '../shared/use-viewer';

/**
 * identity-access as the profile screens use it: the profile, signed-in devices, data exports and
 * account deletion. All of it is wired in the container and runs under the person's RLS session.
 */
export function useProfile(): UseQueryResult<ProfileDto> {
  const container = useContainer();
  const viewer = useViewer();
  return useQuery({
    queryKey: customerKeys.identity.profile(viewer.key),
    queryFn: () => unwrapAsync(container.identity.getProfile.execute({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useUpdateProfile() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) =>
      unwrapAsync(container.identity.updateProfile.execute(input, viewer.actor())),
    onSuccess: (profile) => {
      container.haptics.play('actionConfirmed');
      queryClient.setQueryData(customerKeys.identity.profile(viewer.key), profile);
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}

/** Devices signed in to this account; the current one is marked (`isCurrent`). */
export function useSessions(): UseQueryResult<readonly SessionDto[]> {
  const container = useContainer();
  const viewer = useViewer();
  const { session } = useAuth();
  return useQuery({
    queryKey: customerKeys.identity.sessions(viewer.key),
    queryFn: () =>
      unwrapAsync(
        container.identity.listSessions.execute(
          { includeRevoked: false, currentSupabaseSessionId: session?.sessionId ?? null },
          viewer.actor(),
        ),
      ),
    enabled: viewer.signedIn,
    // Device lists name places and networks: keep them out of the offline snapshot.
    meta: { persist: false },
  });
}

export function useRevokeSession() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      unwrapAsync(container.identity.revokeSession.execute({ sessionId }, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.identity.sessions(viewer.key) });
    },
  });
}

export function useRevokeOtherSessions() {
  const container = useContainer();
  const viewer = useViewer();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrapAsync(
        container.identity.revokeOtherSessions.execute(
          { currentSupabaseSessionId: session?.sessionId ?? null },
          viewer.actor(),
        ),
      ),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.identity.sessions(viewer.key) });
    },
  });
}

/** Export jobs; a queued or running export is polled until the worker finishes it. */
export function useDataExports(): UseQueryResult<readonly DataExportJobDto[]> {
  const container = useContainer();
  const viewer = useViewer();
  return useQuery({
    queryKey: customerKeys.identity.exports(viewer.key),
    queryFn: () =>
      unwrapAsync(container.identity.listDataExportJobs.execute({ limit: 5 }, viewer.actor())),
    enabled: viewer.signedIn,
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.status === 'queued' || job.status === 'running') === true
        ? 10_000
        : false,
  });
}

export function useRequestDataExport() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrapAsync(container.identity.requestDataExport.execute({}, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.identity.exports(viewer.key) });
    },
  });
}

/** Schedules or cancels account deletion (identity-access keeps a grace period). */
export function useAccountDeletion() {
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  const refresh = (profile: ProfileDto) => {
    queryClient.setQueryData(customerKeys.identity.profile(viewer.key), profile);
  };
  const request = useMutation({
    mutationFn: () =>
      unwrapAsync(
        container.identity.requestAccountDeletion.execute(
          { source: 'account_settings' },
          viewer.actor(),
        ),
      ),
    onSuccess: (outcome) => {
      container.haptics.play('attention');
      refresh(outcome.profile);
    },
  });
  const cancel = useMutation({
    mutationFn: () =>
      unwrapAsync(
        container.identity.cancelAccountDeletion.execute(
          { source: 'account_settings' },
          viewer.actor(),
        ),
      ),
    onSuccess: (outcome) => {
      container.haptics.play('actionConfirmed');
      refresh(outcome.profile);
    },
  });
  return { request, cancel };
}
