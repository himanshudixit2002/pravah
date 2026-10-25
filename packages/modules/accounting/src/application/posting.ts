import {
  err,
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type IsoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { Journal } from '../domain/journal';
import { type AccountingPeriod, type FiscalYear } from '../domain/period';
import { type PostJournalOptions } from '../domain/ports';
import { type AccountingDeps } from './deps';
import { journalPostedEvent, publishAll } from './events';

/**
 * Who posts and on whose behalf: a member's `ActorContext` satisfies it; event handlers pass the
 * triggering event's correlation id and its id as the causation id.
 */
export interface PostingActor {
  readonly actorId: UserId | null;
  readonly correlationId: string;
  readonly causationId?: string | null;
  readonly clock: Clock;
}

export interface ResolvedPeriod {
  readonly fiscalYear: FiscalYear;
  readonly period: AccountingPeriod;
  readonly options: PostJournalOptions;
}

/** Finds (or creates) the period for a date and refuses locked ones; the database re-checks both. */
export async function resolveOpenPeriod(
  deps: Pick<AccountingDeps, 'periods'>,
  organizationId: OrganizationId,
  date: IsoDate,
  fiscalYearStartMonth: number,
  actor: PostingActor,
): AsyncResult<ResolvedPeriod> {
  const ensured = await deps.periods.ensurePeriodFor(organizationId, date, fiscalYearStartMonth);
  if (!ensured.ok) return ensured;
  const { fiscalYear, period } = ensured.value;
  // Same order as `app.acct_post`: a closed year's periods are locked, so locked is reported first.
  if (period.status === 'locked')
    return err(AccountingErrors.PeriodLocked({ periodId: period.id, date }));
  if (fiscalYear.status === 'closed')
    return err(AccountingErrors.FiscalYearClosed({ fiscalYearId: fiscalYear.id, date }));
  return ok({ fiscalYear, period, options: postingOptions(period.id, fiscalYear.label, actor) });
}

export function postingOptions(
  periodId: AccountingPeriod['id'],
  fiscalYearLabel: string,
  actor: PostingActor,
): PostJournalOptions {
  return {
    periodId,
    fiscalYearLabel,
    by: actor.actorId,
    at: actor.clock.now(),
    correlationId: actor.correlationId,
    causationId: actor.causationId ?? null,
  };
}

/**
 * Posts a draft journal: resolves the period, hands the journal to the repository (one SQL
 * transaction in production) and publishes `JournalPosted`. Shared by manual posting, approval, the
 * event handlers, recurring journals, transfers and opening balances.
 */
export async function postJournal(
  deps: Pick<AccountingDeps, 'journals' | 'periods' | 'publisher' | 'ids'>,
  journal: Journal,
  fiscalYearStartMonth: number,
  actor: PostingActor,
): AsyncResult<Journal> {
  const resolved = await resolveOpenPeriod(
    deps,
    journal.organizationId,
    journal.journalDate,
    fiscalYearStartMonth,
    actor,
  );
  if (!resolved.ok) return resolved;
  const posted = await deps.journals.post(journal, resolved.value.options);
  if (!posted.ok) return posted;
  // An idempotent re-post returns the earlier journal; its event already went out.
  if (posted.value.id === journal.id) await publishPosted(deps, posted.value, actor);
  return posted;
}

/** Publishes `JournalPosted` for a journal a repository just posted (no-op publisher in production). */
export async function publishPosted(
  deps: Pick<AccountingDeps, 'publisher' | 'ids'>,
  journal: Journal,
  actor: PostingActor,
): Promise<void> {
  await publishAll(deps.publisher, [
    journalPostedEvent(journal, {
      ids: deps.ids,
      clock: actor.clock,
      actorId: actor.actorId,
      correlationId: actor.correlationId,
      causationId: actor.causationId ?? null,
    }),
  ]);
}

/** Builds a draft journal from lines; a convenience for the use cases that post programmatically. */
export function draftJournal(
  ids: IdGenerator,
  input: Omit<Parameters<typeof Journal.create>[0], 'id'>,
): ReturnType<typeof Journal.create> {
  return Journal.create({ id: ids.next<'JournalId'>(), ...input });
}
