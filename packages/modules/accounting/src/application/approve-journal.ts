import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { AccountingErrors } from '../domain/errors';
import { type JournalId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, type Journal } from '../domain/journal';
import {
  ApproveJournalInputSchema,
  type ApproveJournalInput,
  type JournalDto,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { postJournal } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'journals' | 'periods' | 'settings' | 'publisher' | 'ids' | 'entitlements'
>;

/**
 * Loads a draft or pending journal for a maker-checker decision: it must exist, still be
 * unposted, and match the version the reviewer saw.
 */
export async function loadReviewableJournal(
  deps: Pick<AccountingDeps, 'journals'>,
  organizationId: OrganizationId,
  journalId: string,
  expectedVersion: number | undefined,
): AsyncResult<Journal> {
  const found = await deps.journals.findById(organizationId, journalId as JournalId);
  if (!found.ok) return found;
  const journal = found.value;
  if (journal === null) return err(AccountingErrors.JournalNotFound({ journalId }));
  if (journal.isPosted())
    return err(
      AccountingErrors.JournalImmutable({ journalId: journal.id, status: journal.status }),
    );
  if (expectedVersion !== undefined && expectedVersion !== journal.version) {
    return err(
      CommonErrors.Conflict({
        record: 'journal',
        actual: journal.version,
        expected: expectedVersion,
      }),
    );
  }
  return ok(journal);
}

/**
 * Maker-checker (`ledger.post`, `accounting.full`): posts a draft or pending journal. A journal
 * waiting for approval, and any manual journal while the organisation requires approval, needs a
 * checker other than its author, unless the author holds the wildcard permission (owners of very
 * small businesses work alone). `acct_post_journal` enforces the same rule.
 */
export class ApproveJournalUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: ApproveJournalInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ApproveJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const journal = await loadReviewableJournal(
      this.deps,
      orgId.value,
      parsed.value.journalId,
      parsed.value.expectedVersion,
    );
    if (!journal.ok) return journal;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const author = journal.value.snapshot().createdBy;
    const needsChecker =
      journal.value.status === 'pending_approval' ||
      (settings.value.requireJournalApproval &&
        journal.value.sourceType === JOURNAL_SOURCE_TYPES.manual);
    if (needsChecker && author !== null && author === ctx.actorId && ctx.permissions !== '*')
      return err(CommonErrors.Forbidden({ reason: 'a journal cannot be approved by its author' }));
    const posted = await postJournal(
      this.deps,
      journal.value,
      settings.value.fiscalYearStartMonth,
      ctx,
    );
    if (!posted.ok) return posted;
    return ok(toJournalDto(posted.value));
  }
}
