import {
  type AnyDomainEvent,
  type EventEnvelope,
  type EventName,
  type EventOf,
} from '@pravah/events';
import { err, ok, type Result } from '@pravah/kernel';
import { AccountingErrors } from '../errors';
import {
  type AnyPostingRule,
  type PostingContext,
  type PostingDraft,
  type PostingRule,
} from './types';

/** Narrows an envelope to one catalog event by name (the dispatcher already parsed the payload). */
export function isEventNamed<N extends EventName>(
  event: EventEnvelope,
  name: N,
): event is EventOf<N> {
  return event.name === name;
}

/**
 * Event name -> posting rule. A new business event becomes a ledger entry by registering one rule;
 * the generic handler factory subscribes to every registered name.
 */
export class PostingRuleRegistry {
  private readonly rules = new Map<EventName, AnyPostingRule>();

  register<N extends EventName>(event: N, rule: PostingRule<N>): this {
    if (this.rules.has(event)) throw new Error(`Posting rule already registered: ${event}`);
    // The map erases the event type; the guard narrows it back before the rule runs.
    this.rules.set(event, (candidate, context) =>
      isEventNamed(candidate, event)
        ? rule(candidate, context)
        : err(AccountingErrors.PostingRuleMissing({ event: candidate.name })),
    );
    return this;
  }

  has(event: EventName): boolean {
    return this.rules.has(event);
  }

  eventNames(): readonly EventName[] {
    return [...this.rules.keys()];
  }

  build(event: AnyDomainEvent, context: PostingContext): Result<PostingDraft | null> {
    const rule = this.rules.get(event.name);
    if (!rule) return err(AccountingErrors.PostingRuleMissing({ event: event.name }));
    const built = rule(event, context);
    if (!built.ok) return built;
    if (built.value === null) return ok(null);
    if (built.value.lines.length === 0) return ok(null);
    return built;
  }
}
