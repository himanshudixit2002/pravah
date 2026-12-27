import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { type AdjustSubmission } from './adjust-form';

/** Open low-stock alerts for the counter's branch (all visible branches without one). */
export function useLowStock() {
  const { userId, organizationId, branch, actorContext } = useBusinessSession();
  const { inventory } = useBusinessServices();
  const branchId = branch?.id ?? null;
  return useQuery({
    queryKey: businessKeys.inventory.lowStock(userId, organizationId, branchId),
    queryFn: () =>
      unwrapAsync(
        requireService(inventory, 'inventory').queries.listLowStock.execute(
          branchId === null ? {} : { locationId: branchId },
          actorContext(),
        ),
      ),
    enabled: inventory !== null,
  });
}

/** The product (catalog) with its variants, for the stock detail screen. */
export function useProduct(productId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { catalog } = useBusinessServices();
  return useQuery({
    queryKey: ['catalog', 'product', userId, organizationId, productId] as const,
    queryFn: () => unwrapAsync(catalog.getProduct.execute({ productId }, actorContext())),
  });
}

/** Stock of the given variants at every branch the member can see. */
export function useStockLevels(productId: string, variantIds: readonly string[]) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { inventory } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.inventory.levels(userId, organizationId, productId),
    queryFn: () =>
      unwrapAsync(
        requireService(inventory, 'inventory').queries.getStockLevels.execute(
          { variantIds: [...variantIds], limit: 100 },
          actorContext(),
        ),
      ),
    enabled: inventory !== null && variantIds.length > 0,
  });
}

export interface AdjustRequest {
  readonly locationId: string;
  readonly variantId: string;
  readonly submission: AdjustSubmission;
  /** One per opened form: a retried save after a dropped connection is not applied twice. */
  readonly idempotencyKey: string;
}

/** A shelf adjustment through inventory's `AdjustStock` (checks `inventory.adjust` in SQL). */
export function useAdjustStock() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { inventory } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ locationId, variantId, submission, idempotencyKey }: AdjustRequest) =>
      unwrapAsync(
        requireService(inventory, 'inventory').useCases.adjustStock.execute(
          {
            locationId,
            lines: [
              {
                variantId,
                kind: submission.kind,
                ...(submission.delta === null ? {} : { delta: submission.delta }),
                ...(submission.counted === null ? {} : { counted: submission.counted }),
              },
            ],
            reason: submission.reason,
            idempotencyKey,
          },
          actorContext(),
        ),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: businessKeys.inventory.all(userId, organizationId),
      });
    },
  });
}
