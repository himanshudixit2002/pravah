import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import {
  type DrawEntryGroup,
  type DrawPublic,
  type DrawSummary,
  type DrawVerification,
  type InstantWinPlay,
  type LoyaltyDetail,
  type LoyaltySummary,
  type PrizeClaimInput,
  type Winning,
} from '../data/engagement';
import { CustomerErrors } from '../data/errors';
import { customerKeys } from '../data/query-keys';
import { useSourceQuery, type SourcedQuery } from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

export function useUpcomingDraws(): SourcedQuery<readonly DrawSummary[]> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.upcoming(viewer.key),
    run: (source) => unwrapAsync(source.listUpcomingDraws({}, viewer.actor())),
  });
}

export function useMyEntries(): SourcedQuery<readonly DrawEntryGroup[]> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.entries(viewer.key),
    run: (source) => unwrapAsync(source.listMyEntries({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

/** A draw's public page; while it runs it refreshes every few seconds for the live reveal. */
export function useDraw(drawId: string): SourcedQuery<DrawPublic> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.draw(viewer.key, drawId),
    run: (source) => unwrapAsync(source.getDraw({ drawId }, viewer.actor())),
    enabled: drawId !== '',
    refetchInterval: (draw) =>
      draw?.status === 'committed' || draw?.status === 'running' ? LIVE_DRAW_POLL_MS : false,
  });
}

/** How often a draw page refreshes while the draw is committed or running. */
export const LIVE_DRAW_POLL_MS = 5000;

export function useDrawVerification(drawId: string): SourcedQuery<DrawVerification> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.verification(drawId),
    run: (source) => unwrapAsync(source.getDrawVerification({ drawId }, viewer.actor())),
    enabled: drawId !== '',
  });
}

export function useWinnings(): SourcedQuery<readonly Winning[]> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.winnings(viewer.key),
    run: (source) => unwrapAsync(source.listMyWinnings({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useWinning(winnerId: string): SourcedQuery<Winning> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.winning(viewer.key, winnerId),
    run: (source) => unwrapAsync(source.getWinning({ winnerId }, viewer.actor())),
    enabled: viewer.signedIn && winnerId !== '',
  });
}

export function useClaimPrize() {
  const { engagement } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PrizeClaimInput): Promise<Winning> => {
      if (engagement === null) {
        return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
      }
      return unwrapAsync(engagement.claimPrize(input, viewer.actor()));
    },
    onSuccess: (winning) => {
      container.haptics.play('actionConfirmed');
      queryClient.setQueryData(customerKeys.engagement.winning(viewer.key, winning.id), winning);
      void queryClient.invalidateQueries({ queryKey: customerKeys.engagement.winnings(viewer.key) });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}

export function usePlay(playId: string): SourcedQuery<InstantWinPlay> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.play(viewer.key, playId),
    run: (source) => unwrapAsync(source.getPlay({ playId }, viewer.actor())),
    enabled: viewer.signedIn && playId !== '',
  });
}

/** Records the reveal; the outcome was decided on the server when the play was granted. */
export function usePlayInstantWin() {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (playId: string): Promise<InstantWinPlay> => {
      if (engagement === null) {
        return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
      }
      return unwrapAsync(engagement.playInstantWin({ playId }, viewer.actor()));
    },
    onSuccess: (play) => {
      queryClient.setQueryData(customerKeys.engagement.play(viewer.key, play.id), play);
      void queryClient.invalidateQueries({ queryKey: customerKeys.rewards.wallet(viewer.key) });
    },
  });
}

export function useLoyaltyList(): SourcedQuery<readonly LoyaltySummary[]> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.loyalty(viewer.key),
    run: (source) => unwrapAsync(source.listLoyalty({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useLoyalty(organizationId: string): SourcedQuery<LoyaltyDetail> {
  const { engagement } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: engagement,
    queryKey: customerKeys.engagement.loyaltyDetail(viewer.key, organizationId),
    run: (source) => unwrapAsync(source.getLoyalty({ organizationId }, viewer.actor())),
    enabled: viewer.signedIn && organizationId !== '',
  });
}
