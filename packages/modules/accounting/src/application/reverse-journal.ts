import { err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { isoDate, toIsoDate, type IsoDate } from '../domain/dates';
import { AccountingErrors } from '../domain/errors';
import { type JournalId } from '../domain/ids';
import { type Journal } from '../domain/journal';
import {
  ReverseJournalInputSchema,
  type JournalDto,
  type ReverseJournalInput,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { publishPosted, resolveOpenPeriod, type PostingActor } from './posting';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'journals' | 'periods' | 'settings' | 'publisher' | 'ids'>;

export interface ReversalOutcome {
  readonly original: Journal;
  readonly reversal: Journal;
}

/**
 * Posts the mirror of a posted journal and marks the original reversed, in one transaction. Shared
 * with the `InvoiceVoided` handler and the statement unmatch. Dated today in the organisation's
 * zone unless a date is given; the date must fall in an open period.
 */
export async function reverseJournal(
  deps: Deps,
  organizationId: OrganizationId,
  original: Journal,
  input: { readonly journalDate: IsoDate | null; readonly reason: string },
  actor: PostingActor,
): AsyncResult<ReversalOutcome> {
  const settings = await deps.settings.get(organizationId);
  if (!settings.ok) return settings;
  const date = input.journalDate ?? toIsoDate(actor.clock.now(), settings.value.timeZone);
  const reversal = original.reverse({
    id: deps.ids.next<'JournalId'>(),
    journalDate: date,
    reason: input.reason,
    createdBy: actor.actorId,
    createdAt: actor.clock.now(),
  });
  if (!reversal.ok) return reversal;
  const resolved = await resolveOpenPeriod(
    deps,
    organizationId,
    date,
    settings.value.fiscalYearStartMonth,
    actor,
  );
  if (!resolved.ok) return resolved;
  const done = await deps.journals.reverse({
    original,
    reversal: reversal.value,
    reason: input.reason,
    posting: resolved.value.options,
  });
  if (!done.ok) return done;
  await publishPosted(deps, done.value.reversal, actor);
  return ok(done.value);
}

/** Corrections never edit a posted journal: they post its mirror image (`ledger.post`, `accounting.full`). */
export class ReverseJournalUseCase {
  constructor(private readonly deps: Deps & Pick<AccountingDeps, 'entitlements'>) {}

  async execute(input: ReverseJournalInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ReverseJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.journals.findById(
      orgId.value,
      parsed.value.journalId as JournalId,
    );
    if (!found.ok) return found;
    if (found.value === null)
      return err(AccountingErrors.JournalNotFound({ journalId: parsed.value.journalId }));
    const reversed = await reverseJournal(
      this.deps,
      orgId.value,
      found.value,
      {
        journalDate:
          parsed.value.journalDate === undefined ? null : isoDate(parsed.value.journalDate),
        reason: parsed.value.reason,
      },
      ctx,
    );
    if (!reversed.ok) return reversed;
    return ok(toJournalDto(reversed.value.reversal));
  }
}
