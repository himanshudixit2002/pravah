import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyEventHandler,
} from '@pravah/events';
import { FixedClock, MemoryLogger, SeededRandomnessSource } from '@pravah/kernel';

/** Everything a use case test usually needs, wired together with deterministic fakes. */
export interface TestHarness {
  readonly clock: FixedClock;
  readonly logger: MemoryLogger;
  readonly random: SeededRandomnessSource;
  readonly bus: InMemoryEventBus;
  readonly processed: InMemoryProcessedEventStore;
  /** Attach handlers to the bus so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
}

export function createTestHarness(options: { now?: string; seed?: number } = {}): TestHarness {
  const clock = new FixedClock(options.now ?? '2026-04-01T09:00:00.000Z');
  const logger = new MemoryLogger();
  const random = new SeededRandomnessSource(options.seed ?? 42);
  const bus = new InMemoryEventBus();
  const processed = new InMemoryProcessedEventStore();
  return {
    clock,
    logger,
    random,
    bus,
    processed,
    subscribe(handlers) {
      bus.attach(new EventDispatcher(handlers, processed, logger));
    },
  };
}

/**
 * Minimal idempotency store fake for use cases that accept idempotency keys.
 */
export class InMemoryIdempotencyStore {
  private readonly entries = new Map<string, unknown>();

  get<T>(key: string): T | undefined {
    return this.entries.get(key) as T | undefined;
  }

  set<T>(key: string, value: T): void {
    this.entries.set(key, value);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }
}
