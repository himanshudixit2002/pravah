import {
  ensureFeature,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { isoDate, toIsoDate, type IsoDate } from '../domain/dates';
import { JOURNAL_SOURCE_TYPES, Journal } from '../domain/journal';
import { advanceRecurring, recurringRunSourceId, type RecurringJournal } from '../domain/recurring';
import {
  RunRecurringJournalsInputSchema,
  type RunRecurringJournalsInput,
  type RunRecurringJournalsOutput,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, isServiceContext, requirePermissionOrService } from './access';
import { type AccountingDeps } from './deps';
import { toJournalDto } from './dto';
import { postJournal } from './posting';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'recurring' | 'settings' | 'journals' | 'periods' | 'publisher' | 'ids' | 'entitlements'
>;

/** Guard against a template that was never advanced: at most this many catch-up runs per invocation. */
const MAX_CATCH_UP_RUNS = 12;

interface RunOutcome {
  readonly posted: Journal[];
  readonly skipped: number;
}

/**
 * Scheduled job (service role via pg_cron, or a member with `ledger.post` for their own
 * organisation). Posts every due template, dated on the scheduled day, with source
 * `(recurring, template:date)` so a re-run never posts twice. A failure on one template is logged
 * and skipped so the rest still run; organisations no longer on `accounting.full` are skipped too.
 */
export class RunRecurringJournalsUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: RunRecurringJournalsInput,
    ctx: ActorContext,
  ): AsyncResult<RunRecurringJournalsOutput> {
    const allowed = requirePermissionOrService(ctx, PERMISSIONS.post);
    if (!allowed.ok) return allowed;
    // The service role sweeps every organisation (or the one in its context); a member only theirs.
    let organizationFilter: OrganizationId | null = ctx.organizationId;
    if (!isServiceContext(ctx)) {
      const orgId = requireOrganization(ctx);
      if (!orgId.ok) return orgId;
      organizationFilter = orgId.value;
    }
    const parsed = parseInput(RunRecurringJournalsInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf =
      parsed.value.asOf === undefined ? toIsoDate(ctx.clock.now()) : isoDate(parsed.value.asOf);
    const due = await this.deps.recurring.listDue(asOf);
    if (!due.ok) return due;
    const posted: Journal[] = [];
    let skipped = 0;
    for (const template of due.value) {
      if (organizationFilter !== null && template.organizationId !== organizationFilter) continue;
      const result = await this.runOne(template, asOf, ctx);
      posted.push(...result.posted);
      skipped += result.skipped;
    }
    return ok({ posted: posted.map(toJournalDto), skipped });
  }

  private async runOne(
    start: RecurringJournal,
    asOf: IsoDate,
    ctx: ActorContext,
  ): Promise<RunOutcome> {
    const posted: Journal[] = [];
    const entitled = await ensureFeature(
      this.deps.entitlements,
      start.organizationId,
      FEATURES.full,
    );
    if (!entitled.ok) {
      ctx.logger.info('recurring journal skipped: plan lacks the feature', {
        recurringId: start.id,
      });
      return { posted, skipped: 1 };
    }
    const settings = await this.deps.settings.get(start.organizationId);
    if (!settings.ok) return { posted, skipped: 1 };
    let template = start;
    for (let run = 0; run < MAX_CATCH_UP_RUNS && template.nextRunAt <= asOf; run += 1) {
      const runDate = template.nextRunAt;
      const journal = Journal.create({
        id: this.deps.ids.next<'JournalId'>(),
        organizationId: template.organizationId,
        journalDate: runDate,
        narration: template.template.narration,
        lines: template.template.lines,
        currency: template.template.currency,
        sourceType: JOURNAL_SOURCE_TYPES.recurring,
        sourceId: recurringRunSourceId(template.id, runDate),
        branchId: template.template.branchId,
        createdAt: ctx.clock.now(),
      });
      if (!journal.ok) {
        ctx.logger.warn('recurring journal template is invalid', {
          recurringId: template.id,
          code: journal.error.code,
        });
        return { posted, skipped: 1 };
      }
      const result = await postJournal(
        this.deps,
        journal.value,
        settings.value.fiscalYearStartMonth,
        ctx,
      );
      if (!result.ok) {
        ctx.logger.warn('recurring journal could not post', {
          recurringId: template.id,
          runDate,
          code: result.error.code,
        });
        return { posted, skipped: 1 };
      }
      posted.push(result.value);
      const advanced = await this.deps.recurring.save(
        advanceRecurring(template, runDate, ctx.clock.now()),
      );
      if (!advanced.ok) return { posted, skipped: 1 };
      template = advanced.value;
    }
    return { posted, skipped: 0 };
  }
}
