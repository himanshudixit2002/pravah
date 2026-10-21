import { PlanLimitReached, type EventPublisher } from '@pravah/events';
import { ok, type AsyncResult, type Clock, type IdGenerator } from '@pravah/kernel';
import { type PlanLimitReporter } from '../../domain/ports';

type Report = Parameters<PlanLimitReporter['report']>[0];

/** Publishes `PlanLimitReached` on the test bus and keeps every report for assertions. */
export class InMemoryPlanLimitReporter implements PlanLimitReporter {
  readonly reports: Report[] = [];

  constructor(
    private readonly deps: {
      readonly publisher: EventPublisher;
      readonly clock: Clock;
      readonly ids: IdGenerator;
    },
  ) {}

  async report(input: Report): AsyncResult<void> {
    this.reports.push(input);
    await this.deps.publisher.publish([
      PlanLimitReached.create(
        {
          organizationId: input.organizationId,
          limitKey: input.limitKey,
          limit: input.limit,
          used: input.used,
        },
        {
          id: this.deps.ids.next(),
          occurredAt: this.deps.clock.now(),
          organizationId: input.organizationId,
          actorId: input.actorId,
          correlationId: input.correlationId,
        },
      ),
    ]);
    return ok();
  }
}
