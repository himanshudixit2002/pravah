import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

/** Name searches start at two characters; phone searches once six digits are typed. */
export const MIN_CUSTOMER_QUERY = 2;

/**
 * CRM search (customers `ListCustomers`: trigram on the name, substring on phone and email).
 * With `listWhenEmpty`, an empty query lists the newest customers instead of nothing.
 */
export function useCustomerSearch(
  query: string,
  options: { readonly listWhenEmpty?: boolean } = {},
) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { customers } = useBusinessServices();
  const search = query.trim();
  const listing = search.length === 0 && options.listWhenEmpty === true;
  return useQuery({
    queryKey: businessKeys.customers.search(userId, organizationId, search),
    queryFn: () =>
      unwrapAsync(
        requireService(customers, 'customers').queries.listCustomers.execute(
          listing ? { limit: 30 } : { search, limit: 20 },
          actorContext(),
        ),
      ),
    enabled: customers !== null && (listing || search.length >= MIN_CUSTOMER_QUERY),
    staleTime: 30_000,
  });
}

/** Profile, addresses, purchase stats and segments of one customer. */
export function useCustomer360(customerId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { customers } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.customers.detail(userId, organizationId, customerId),
    queryFn: () =>
      unwrapAsync(
        requireService(customers, 'customers').queries.getCustomer360.execute(
          { customerId },
          actorContext(),
        ),
      ),
    enabled: customers !== null,
  });
}

/**
 * Records a walk-in customer at the counter, or hands back the existing one with the same phone
 * (customers' `onDuplicate: 'return_existing'`, made for POS flows).
 */
export function useRecordCustomer() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { customers } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { readonly name: string; readonly phone: string }) =>
      unwrapAsync(
        requireService(customers, 'customers').useCases.createCustomer.execute(
          {
            displayName: input.name.trim(),
            phone: input.phone,
            source: 'pos',
            onDuplicate: 'return_existing',
          },
          actorContext(),
        ),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: businessKeys.customers.all(userId, organizationId),
      });
    },
  });
}
