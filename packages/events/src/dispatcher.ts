import { isDomainError, noopLogger, type Logger } from '@pravah/kernel';
import {
  type AnyEventHandler,
  type DispatchOutcome,
  type DispatchReport,
  type EventHandler,
  type ProcessedEventStore,
} from './ports';
import { type AnyDomainEvent, type EventName } from './types';

export class InMemoryProcessedEventStore implements ProcessedEventStore {
  private readonly seen = new Set<string>();

  wasProcessed(eventId: string, handlerName: string): Promise<boolean> {
    return Promise.resolve(this.seen.has(`${eventId}:${handlerName}`));
  }

  markProcessed(eventId: string, handlerName: string): Promise<void> {
    this.seen.add(`${eventId}:${handlerName}`);
    return Promise.resolve();
  }
}

/**
 * Routes one event to every handler subscribed to its name. Each handler runs at most once per event
 * (checked against the ProcessedEventStore), failures are isolated per handler and reported, never thrown.
 */
export class EventDispatcher {
  private readonly handlersByEvent = new Map<EventName, AnyEventHandler[]>();

  constructor(
    handlers: readonly AnyEventHandler[],
    private readonly processed: ProcessedEventStore,
    private readonly logger: Logger = noopLogger,
  ) {
    const names = new Set<string>();
    for (const handler of handlers) {
      if (names.has(handler.name)) throw new Error(`Duplicate handler name: ${handler.name}`);
      names.add(handler.name);
      const list = this.handlersByEvent.get(handler.event) ?? [];
      list.push(handler);
      this.handlersByEvent.set(handler.event, list);
    }
  }

  handlersFor(event: EventName): readonly AnyEventHandler[] {
    return this.handlersByEvent.get(event) ?? [];
  }

  async dispatch(event: AnyDomainEvent, attempt = 1): Promise<DispatchReport> {
    const outcomes: DispatchOutcome[] = [];
    const logger = this.logger.child({
      eventId: event.id,
      eventName: event.name,
      correlationId: event.correlationId,
    });
    for (const handler of this.handlersFor(event.name)) {
      outcomes.push(await this.runHandler(handler, event, attempt, logger));
    }
    return {
      eventId: event.id,
      eventName: event.name,
      outcomes,
      allSucceeded: outcomes.every((o) => o.status !== 'failed'),
    };
  }

  private async runHandler(
    handler: AnyEventHandler,
    event: AnyDomainEvent,
    attempt: number,
    logger: Logger,
  ): Promise<DispatchOutcome> {
    if (await this.processed.wasProcessed(event.id, handler.name)) {
      return { handlerName: handler.name, status: 'skipped_duplicate' };
    }
    try {
      const result = await (handler as EventHandler<typeof event.name>).handle(event, {
        logger,
        attempt,
      });
      if (!result.ok) {
        logger.warn('event handler returned error', {
          handler: handler.name,
          code: result.error.code,
          message: result.error.message,
        });
        return {
          handlerName: handler.name,
          status: 'failed',
          errorCode: result.error.code,
          errorMessage: result.error.message,
        };
      }
      await this.processed.markProcessed(event.id, handler.name);
      return { handlerName: handler.name, status: 'handled' };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logger.error('event handler threw', { handler: handler.name, message });
      return {
        handlerName: handler.name,
        status: 'failed',
        errorCode: isDomainError(cause) ? cause.code : 'UNEXPECTED',
        errorMessage: message,
      };
    }
  }
}
