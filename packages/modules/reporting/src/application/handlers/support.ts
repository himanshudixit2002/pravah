import { type EventName, type HandlerContext } from '@pravah/events';
import { asId, err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { ReportingErrors } from '../../domain/errors';
import { type ApplyOutcome } from '../../domain/ports';
import { type ReportingDeps } from '../deps';

/** What the handlers need: the projection stores, prices for MRR, the calendar and the clock. */
export type HandlerDeps = Pick<
  ReportingDeps,
  'sales' | 'costs' | 'growth' | 'platform' | 'planPricing' | 'calendar' | 'clock'
>;

/** Handler names are globally unique (`<module>.<purpose>`): idempotency is per (event, handler). */
export function handlerName(event: EventName): string {
  return `reporting.on${event}`;
}

export function organizationOf(id: string): OrganizationId {
  return asId<'OrganizationId'>(id);
}

/** Minor units of a payload amount, refusing an amount in another currency than expected. */
export function minorIn(
  money: { readonly amount: string; readonly currency: string },
  currency: string,
  field: string,
): Result<bigint, DomainError> {
  return money.currency === currency
    ? ok(BigInt(money.amount))
    : err(ReportingErrors.CurrencyMismatch({ field, expected: currency, actual: money.currency }));
}

/** A duplicate is success: the store already holds this event's effect. */
export function settle(
  outcome: Result<ApplyOutcome, DomainError>,
  context: HandlerContext,
  event: { readonly id: string; readonly name: string },
): Result<void, DomainError> {
  if (!outcome.ok) return outcome;
  if (outcome.value === 'duplicate') {
    context.logger.debug('reporting projection already applied', {
      eventId: event.id,
      event: event.name,
    });
  }
  return ok();
}

/** Runs the projections of one event in order, stopping at the first failure (retried later). */
export async function settleAll(
  steps: readonly (() => Promise<Result<ApplyOutcome, DomainError>>)[],
  context: HandlerContext,
  event: { readonly id: string; readonly name: string },
): Promise<Result<void, DomainError>> {
  for (const step of steps) {
    const settled = settle(await step(), context, event);
    if (!settled.ok) return settled;
  }
  return ok();
}
