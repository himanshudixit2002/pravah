import { type EventEnvelope } from './envelope';
import { type EventDispatcher } from './dispatcher';
import { parseDomainEvent } from './parse';
import { type DispatchReport, type EventPublisher } from './ports';
import { type AnyDomainEvent } from './types';

/**
 * Test and demo transport: publishing dispatches synchronously (after the current call) to the attached
 * dispatcher. Also records every published event so tests can assert on them.
 */
export class InMemoryEventBus implements EventPublisher {
  readonly published: AnyDomainEvent[] = [];
  readonly reports: DispatchReport[] = [];
  private dispatcher: EventDispatcher | null = null;

  attach(dispatcher: EventDispatcher): void {
    this.dispatcher = dispatcher;
  }

  async publish(events: readonly EventEnvelope[]): Promise<void> {
    for (const raw of events) {
      const parsed = parseDomainEvent(raw);
      if (!parsed.ok)
        throw new Error(
          `Refusing to publish invalid event: ${parsed.error.toString()} ${JSON.stringify(parsed.error.details)}`,
        );
      this.published.push(parsed.value);
      if (this.dispatcher) this.reports.push(await this.dispatcher.dispatch(parsed.value));
    }
  }

  /** Events of one name, typed. */
  ofName<N extends AnyDomainEvent['name']>(name: N): Extract<AnyDomainEvent, { name: N }>[] {
    return this.published.filter((e): e is Extract<AnyDomainEvent, { name: N }> => e.name === name);
  }

  clear(): void {
    this.published.length = 0;
    this.reports.length = 0;
  }
}
