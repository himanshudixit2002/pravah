import 'server-only';
import { type ActorContext } from '@pravah/kernel';
import { type Container } from '@/server/container';
import { type PartyType } from '../shared/paths';

/** At most this many names are resolved per page; the rest show their short reference. */
const MAX_NAMES = 50;

/**
 * Display names for ledger parties. Accounting keeps party ids opaque; customer names come from
 * the customers module (when the member may view customers), vendor names wait for purchasing to
 * be wired (SHELL_REQUESTS.md, finance #5). Unknown names map to nothing, never to an error.
 */
export async function resolvePartyNames(
  container: Container,
  ctx: ActorContext,
  partyType: PartyType,
  partyIds: readonly string[],
  canViewCustomers: boolean,
): Promise<ReadonlyMap<string, string>> {
  if (partyType !== 'customer' || !canViewCustomers) return new Map();
  const ids = [...new Set(partyIds)].slice(0, MAX_NAMES);
  const entries = await Promise.all(
    ids.map(async (customerId) => {
      const found = await container.customers.queries.getCustomer360.execute({ customerId }, ctx);
      return found.ok ? ([customerId, found.value.customer.displayName] as const) : null;
    }),
  );
  return new Map(entries.filter((entry): entry is readonly [string, string] => entry !== null));
}

/** "Customer · 1a2b3c" when no name is known: enough to tell parties apart and search. */
export function shortReference(partyId: string): string {
  return partyId.replace(/-/g, '').slice(0, 6).toUpperCase();
}
