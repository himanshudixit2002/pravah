import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useContainer } from '@/providers/ContainerProvider';
import { type Cart } from '../cart/cart';
import { useBusinessSession } from '../session/BusinessSession';
import {
  heldCartScope,
  holdCart,
  listHeldCarts,
  removeHeldCart,
  type HeldCart,
} from './held-carts';

/** Local to this device: the query cache only mirrors AsyncStorage (never persisted twice). */
function heldKey(userId: string, scope: string) {
  return ['sales', 'held-carts', userId, scope] as const;
}

function useScope() {
  const { userId, organizationId, branch } = useBusinessSession();
  return { userId, scope: heldCartScope(organizationId, branch?.id ?? null) };
}

export function useHeldCarts() {
  const { storage } = useContainer();
  const { userId, scope } = useScope();
  return useQuery({
    queryKey: heldKey(userId, scope),
    queryFn: () => listHeldCarts(storage, userId, scope),
    meta: { persist: false },
  });
}

/** Parks the bill under a label (the customer's name, or the time it was parked). */
export function useHoldCart() {
  const { storage, ids, clock } = useContainer();
  const { userId, scope } = useScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      readonly cart: Cart;
      readonly label: string;
    }): Promise<HeldCart> => {
      const held: HeldCart = {
        id: ids.next(),
        label: input.label,
        heldAt: clock.now().toISOString(),
        cart: input.cart,
      };
      await holdCart(storage, userId, scope, held);
      return held;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: heldKey(userId, scope) });
    },
  });
}

export function useRemoveHeldCart() {
  const { storage } = useContainer();
  const { userId, scope } = useScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => removeHeldCart(storage, userId, scope, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: heldKey(userId, scope) });
    },
  });
}
