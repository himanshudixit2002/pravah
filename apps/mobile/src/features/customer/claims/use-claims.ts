import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useRealtimeInvalidation } from '@/lib/realtime';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import { customerKeys } from '../data/query-keys';
import {
  type ClaimByInvoiceNumberInput,
  type ClaimDetail,
  type ClaimSummary,
} from '../data/rewards';
import { useSourceQuery, type SourcedQuery } from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';
import { claimOutcome } from './claim-status';

/** The customer's claims, refreshed live as the business reviews them (Realtime on `claims`). */
export function useClaims(): SourcedQuery<readonly ClaimSummary[]> {
  const { rewards } = useCustomerSources();
  const viewer = useViewer();
  const key = customerKeys.rewards.claims(viewer.key);
  useRealtimeInvalidation(
    { table: 'claims', filter: `user_id=eq.${viewer.userId ?? ''}` },
    key,
    rewards !== null && viewer.signedIn,
  );
  return useSourceQuery({
    source: rewards,
    queryKey: key,
    run: (source) => unwrapAsync(source.listMyClaims({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function useClaim(claimId: string): SourcedQuery<ClaimDetail> {
  const { rewards } = useCustomerSources();
  const viewer = useViewer();
  const key = customerKeys.rewards.claim(viewer.key, claimId);
  useRealtimeInvalidation(
    { table: 'claims', event: 'UPDATE', filter: `id=eq.${claimId}` },
    key,
    rewards !== null && viewer.signedIn,
  );
  return useSourceQuery({
    source: rewards,
    queryKey: key,
    run: (source) => unwrapAsync(source.getClaim({ claimId }, viewer.actor())),
    enabled: viewer.signedIn && claimId !== '',
  });
}

export type ClaimRequest =
  | { readonly route: 'qr'; readonly token: string }
  | ({ readonly route: 'invoiceNumber' } & ClaimByInvoiceNumberInput);

/**
 * Submits a claim (invoice QR or bill details). Everything a claim can grant is refreshed after:
 * wallet, claims, draw entries, loyalty. The outcome plays its haptic here, once.
 */
export function useSubmitClaim() {
  const { rewards } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ClaimRequest): Promise<ClaimDetail> => {
      if (rewards === null) {
        return Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
      }
      return unwrapAsync(
        request.route === 'qr'
          ? rewards.submitClaimByQr({ token: request.token }, viewer.actor())
          : rewards.submitClaimByInvoiceNumber(
              {
                organizationId: request.organizationId,
                invoiceNumber: request.invoiceNumber,
                amount: request.amount,
                invoiceDate: request.invoiceDate,
              },
              viewer.actor(),
            ),
      );
    },
    onSuccess: (claim) => {
      container.haptics.play(claimOutcome(claim) === 'rejected' ? 'actionFailed' : 'actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.rewards.all });
      void queryClient.invalidateQueries({ queryKey: customerKeys.engagement.all });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}
