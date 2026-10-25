import { type AnyDomainEvent, type EventName } from '@pravah/events';
import { err, ok, type Result } from '@pravah/kernel';
import { AccountingErrors } from '../errors';
import {
  type AnyPostingRule,
  type PostingContext,
  type PostingDraft,
  type PostingRule,
} from './types';

/**
 * Event name -> posting rule. A new business event becomes a ledger entry by registering one rule;
 * the generic handler factory subscribes to every registered name.
 */
export class PostingRuleRegistry {
  private readonly rules = new Map<EventName, AnyPostingRule>();

  register<N extends EventName>(event: N, rule: PostingRule<N>): this {
    if (this.rules.has(event)) throw new Error(`Posting rule already registered: ${event}`);
    // The registry erases the event type; `build` re-checks the name before calling the rule.
    this.rules.set(event, rule as unknown as AnyPostingRule);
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
