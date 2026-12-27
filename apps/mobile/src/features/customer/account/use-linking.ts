import { type ConfirmLinkInput, type LinkVerificationInput } from '@pravah/customers';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import { type LinkedBusinessDto } from '../data/linking';
import { customerKeys } from '../data/query-keys';
import { useSourceQuery, type SourcedQuery } from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

/** Businesses whose records are linked to this account (their invoices and orders show up). */
export function useLinkedBusinesses(): SourcedQuery<readonly LinkedBusinessDto[]> {
  const { linking } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: linking,
    queryKey: customerKeys.customers.linked(viewer.key),
    run: (source) => unwrapAsync(source.listLinkedBusinesses({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

/** Start (code sent to the recorded contact) and confirm a link verification. */
export function useLinkVerification() {
  const { linking } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  const unavailable = () => Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()));
  const start = useMutation({
    mutationFn: (input: LinkVerificationInput) =>
      linking === null ? unavailable() : unwrapAsync(linking.startVerification(input, viewer.actor())),
  });
  const confirm = useMutation({
    mutationFn: (input: ConfirmLinkInput) =>
      linking === null ? unavailable() : unwrapAsync(linking.confirmVerification(input, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.customers.linked(viewer.key) });
      // Newly linked businesses bring their invoices and orders into the purchases hub.
      void queryClient.invalidateQueries({ queryKey: customerKeys.sales.invoices(viewer.key) });
      void queryClient.invalidateQueries({ queryKey: customerKeys.orders.mine(viewer.key) });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
  return { available: linking !== null, start, confirm };
}
