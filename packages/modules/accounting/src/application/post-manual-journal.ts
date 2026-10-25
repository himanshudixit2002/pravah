import {
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { isoDate } from '../domain/dates';
import { type FileId } from '../domain/ids';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import {
  PostManualJournalInputSchema,
  type JournalDto,
  type PostManualJournalInput,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { toLineInputs } from './journal-input';
import { checkAccountsExist, loadLedgerContext } from './ledger-context';
import { postJournal } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  | 'accounts'
  | 'settings'
  | 'bankAccounts'
  | 'journals'
  | 'periods'
  | 'publisher'
  | 'ids'
  | 'entitlements'
>;

/**
 * Manual journal entry (`ledger.post`, `accounting.full`). When the organisation requires approval
 * the journal is saved as `pending_approval` for a second person (`ApproveJournal`); otherwise it
 * posts at once. `saveAsDraft` keeps it editable; `idempotencyKey` makes retries return the first
 * journal (it becomes the source id, which the database keeps unique).
 */
export class PostManualJournalUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: PostManualJournalInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(PostManualJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const branch = requireBranchAccess(ctx, p.branchId as BranchId | null);
    if (!branch.ok) return branch;
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const lines = toLineInputs(p.lines);
    const exist = checkAccountsExist(
      context.value,
      lines.map((l) => l.accountId),
    );
    if (!exist.ok) return exist;
    if (p.idempotencyKey !== undefined) {
      const earlier = await this.deps.journals.findBySource(
        orgId.value,
        JOURNAL_SOURCE_TYPES.manual,
        p.idempotencyKey,
      );
      if (!earlier.ok) return earlier;
      if (earlier.value !== null) return ok(toJournalDto(earlier.value));
    }
    const journal = Journal.create({
      id: this.deps.ids.next<'JournalId'>(),
      organizationId: orgId.value,
      journalDate: isoDate(p.journalDate),
      narration: p.narration,
      lines,
      currency: context.value.settings.currency,
      sourceType: JOURNAL_SOURCE_TYPES.manual,
      sourceId: p.idempotencyKey ?? null,
      branchId: p.branchId as BranchId | null,
      attachmentFileIds: p.attachmentFileIds as FileId[],
      createdBy: ctx.actorId,
      createdAt: ctx.clock.now(),
    });
    if (!journal.ok) return journal;
    if (p.saveAsDraft || context.value.settings.requireJournalApproval) {
      if (!p.saveAsDraft) {
        const submitted = journal.value.submitForApproval(ctx.clock.now());
        if (!submitted.ok) return submitted;
      }
      const saved = await this.deps.journals.saveDraft(journal.value);
      return saved.ok ? ok(toJournalDto(saved.value)) : saved;
    }
    const posted = await postJournal(
      this.deps,
      journal.value,
      context.value.settings.fiscalYearStartMonth,
      ctx,
    );
    if (!posted.ok) return posted;
    return ok(toJournalDto(posted.value));
  }
}
