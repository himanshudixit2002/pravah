import { ok, type AsyncResult } from '@pravah/kernel';
import { pending, ready, type Gateway, type Loaded } from './pending';

/**
 * Reads through a gateway for a page: `pending` when its module is not wired (the page shows the
 * "arriving in this build" state), the data when it is, and the module's error otherwise (which
 * `tenantQuery` turns into a 404, the sign-in redirect or the error boundary).
 */
export async function loadThrough<T>(
  gateway: Gateway,
  read: () => AsyncResult<T>,
): AsyncResult<Loaded<T>> {
  if (!gateway.connected) return ok(pending<T>(gateway.module));
  const result = await read();
  return result.ok ? ok(ready(result.value)) : result;
}
