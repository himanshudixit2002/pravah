import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RejectJournalInputSchema,
  type JournalDto,
  type RejectJournalInput,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { loadReviewableJournal } from './approve-journal';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'journals' | 'entitlements'>;

/**
 * The checker sends a pending journal back to its author as a draft (`ledger.post`,
 * `accounting.full`); nothing reaches the ledger until it is approved.
 */
export class RejectJournalUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: RejectJournalInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(RejectJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const journal = await loadReviewableJournal(
      this.deps,
      orgId.value,
      parsed.value.journalId,
      parsed.value.expectedVersion,
    );
    if (!journal.ok) return journal;
    const rejected = journal.value.reject(ctx.clock.now());
    if (!rejected.ok) return rejected;
    const saved = await this.deps.journals.saveDraft(journal.value);
    if (!saved.ok) return saved;
    ctx.logger.info('journal sent back to its author', {
      journalId: journal.value.id,
      reason: parsed.value.reason ?? null,
    });
    return ok(toJournalDto(saved.value));
  }
}
