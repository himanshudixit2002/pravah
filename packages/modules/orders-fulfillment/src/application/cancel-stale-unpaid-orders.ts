import { ok, type AsyncResult } from '@pravah/kernel';
import { SYSTEM_ACTOR } from '../domain/timeline';
import { type OrdersFulfillmentDeps } from './deps';

export interface StaleUnpaidOutcome {
  readonly cancelled: number;
  readonly failed: number;
}

/** No setting allows less than this; the job only looks at orders older than it. */
const MIN_UNPAID_MINUTES = 5;

/**
 * Job (pg_cron → worker): online-payment orders still unpaid after the business's
 * `autoCancelUnpaidMinutes` are cancelled by the system. Nothing was reserved for them, so this
 * only tidies the list and tells the customer.
 */
export class CancelStaleUnpaidOrdersUseCase {
  constructor(
    private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'settings' | 'clock'>,
  ) {}

  async execute(
    options: { readonly limit?: number; readonly correlationId?: string } = {},
  ): AsyncResult<StaleUnpaidOutcome> {
    const now = this.deps.clock.now();
    const candidates = await this.deps.orders.listStaleUnpaid(
      new Date(now.getTime() - MIN_UNPAID_MINUTES * 60_000),
      options.limit ?? 200,
    );
    if (!candidates.ok) return candidates;
    let cancelled = 0;
    let failed = 0;
    for (const order of candidates.value) {
      const settings = await this.deps.settings.get(order.props.organizationId);
      const minutes = settings.ok ? settings.value.autoCancelUnpaidMinutes : null;
      if (minutes === null) continue;
      if (order.props.timestamps.placedAt.getTime() + minutes * 60_000 > now.getTime()) continue;
      const version = order.props.version;
      const change = order.cancel(SYSTEM_ACTOR, 'The online payment did not arrive in time', now);
      if (!change.ok) continue;
      const saved = await this.deps.orders.saveTransition(order, change.value, version, {
        actor: SYSTEM_ACTOR,
        correlationId: options.correlationId ?? `orders.cancel-stale:${now.toISOString()}`,
        now,
      });
      if (saved.ok) cancelled += 1;
      else failed += 1;
    }
    return ok({ cancelled, failed });
  }
}
