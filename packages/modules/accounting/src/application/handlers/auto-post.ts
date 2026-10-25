import {
  defineHandler,
  type AnyDomainEvent,
  type AnyEventHandler,
  type EventName,
  type HandlerContext,
} from '@pravah/events';
import {
  asId,
  err,
  ok,
  systemClock,
  type AsyncResult,
  type Clock,
  type OrganizationId,
} from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { Journal } from '../../domain/journal';
import { type PostingDraft } from '../../domain/posting-rules';
import { type AccountingDeps } from '../deps';
import { loadLedgerContext } from '../ledger-context';
import { postJournal, type PostingActor } from '../posting';

export type HandlerDeps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'journals'
  | 'periods'
  | 'publisher'
  | 'ids'
  | 'postingRules'
> & {
  /** Clock the handlers stamp journals with (they have no `ActorContext`). */
  readonly clock?: Clock;
};

/** Handler name convention: `accounting.on<Event>`, one per registered posting rule. */
export function handlerNameFor(event: EventName): string {
  return `accounting.on${event}`;
}

/** The worker posts on behalf of the event: no member, the event's correlation, the event as cause. */
export function eventActor(event: AnyDomainEvent, clock: Clock): PostingActor {
  return { actorId: null, correlationId: event.correlationId, causationId: event.id, clock };
}

/**
 * Builds the journal a rule prescribes and posts it with the event's (type, id) as the source, so
 * redelivery of the same event is a no-op at the database. A rule that returns `null` means the
 * event needs no entry and the handler succeeds without posting. Handlers are never gated by plan:
 * the ledger stays complete on every plan (ADR-0080).
 */
export async function postFromEvent(
  deps: HandlerDeps,
  event: AnyDomainEvent,
  context: HandlerContext,
): AsyncResult<Journal | null> {
  if (event.organizationId === null)
    return err(AccountingErrors.MappingMissing({ reason: 'event without organization' }));
  const organizationId = asId<'OrganizationId'>(event.organizationId) as OrganizationId;
  const ledger = await loadLedgerContext(deps, organizationId);
  if (!ledger.ok) return ledger;
  const draft = deps.postingRules.build(event, {
    mapping: ledger.value.mapping,
    settings: ledger.value.settings,
    bankAccounts: ledger.value.bankAccounts,
  });
  if (!draft.ok) return draft;
  if (draft.value === null) {
    context.logger.debug('no ledger entry for event', { event: event.name });
    return ok(null);
  }
  return postDraft(deps, organizationId, draft.value, ledger.value.settings, event);
}

async function postDraft(
  deps: HandlerDeps,
  organizationId: OrganizationId,
  draft: PostingDraft,
  settings: { readonly currency: string; readonly fiscalYearStartMonth: number },
  event: AnyDomainEvent,
): AsyncResult<Journal> {
  const clock = deps.clock ?? systemClock;
  const journal = Journal.create({
    id: deps.ids.next<'JournalId'>(),
    organizationId,
    journalDate: draft.journalDate,
    narration: draft.narration,
    lines: draft.lines,
    currency: settings.currency,
    sourceType: draft.sourceType,
    sourceId: draft.sourceId,
    branchId: draft.branchId,
    createdBy: null,
    createdAt: clock.now(),
  });
  if (!journal.ok) {
    // The rule produced lines that do not add up: the source document is inconsistent.
    return err(
      AccountingErrors.SourceUnbalanced({
        event: event.name,
        sourceId: draft.sourceId,
        cause: journal.error.code,
      }),
    );
  }
  return postJournal(deps, journal.value, settings.fiscalYearStartMonth, eventActor(event, clock));
}

/** One handler per registered event name; the worker subscribes to all of them. */
export function autoPostingHandlers(deps: HandlerDeps): readonly AnyEventHandler[] {
  return deps.postingRules.eventNames().map((name) =>
    defineHandler({
      name: handlerNameFor(name),
      event: name,
      async handle(event, context) {
        const result = await postFromEvent(deps, event as AnyDomainEvent, context);
        return result.ok ? ok() : result;
      },
    }),
  );
}
