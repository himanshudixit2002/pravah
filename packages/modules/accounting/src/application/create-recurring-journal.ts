import {
  ok,
  requireBranchAccess,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { isoDate, toIsoDate } from '../domain/dates';
import { validateJournalLines } from '../domain/journal-line';
import { nextOccurrence, parseSchedule, type RecurringJournal } from '../domain/recurring';
import {
  CreateRecurringJournalInputSchema,
  type CreateRecurringJournalInput,
  type RecurringJournalDto,
} from '../contracts/journals';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toRecurringJournalDto } from './dto';
import { toLineInputs } from './journal-input';
import { checkAccountsExist, loadLedgerContext } from './ledger-context';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'accounts' | 'settings' | 'bankAccounts' | 'recurring' | 'ids' | 'entitlements'
>;

/**
 * Saves a balanced template plus a schedule (`ledger.post`, `accounting.full`);
 * `RunRecurringJournals` posts it when due.
 */
export class CreateRecurringJournalUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: CreateRecurringJournalInput,
    ctx: ActorContext,
  ): AsyncResult<RecurringJournalDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateRecurringJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const branch = requireBranchAccess(ctx, p.branchId as BranchId | null);
    if (!branch.ok) return branch;
    const schedule = parseSchedule(p.schedule);
    if (!schedule.ok) return schedule;
    const context = await loadLedgerContext(this.deps, orgId.value);
    if (!context.ok) return context;
    const lines = toLineInputs(p.lines);
    const exist = checkAccountsExist(
      context.value,
      lines.map((l) => l.accountId),
    );
    if (!exist.ok) return exist;
    const balanced = validateJournalLines(lines, context.value.settings.currency);
    if (!balanced.ok) return balanced;
    const startDate = isoDate(p.startDate);
    const today = toIsoDate(ctx.clock.now(), context.value.settings.timeZone);
    const now = ctx.clock.now();
    const recurring: RecurringJournal = {
      id: this.deps.ids.next<'RecurringJournalId'>(),
      organizationId: orgId.value,
      name: p.name,
      template: {
        narration: p.narration,
        branchId: p.branchId as BranchId | null,
        currency: context.value.settings.currency,
        lines,
      },
      schedule: schedule.value,
      startDate,
      // The first run is the start date itself when it is still ahead, else the next slot after today.
      nextRunAt: startDate >= today ? startDate : nextOccurrence(schedule.value, startDate, today),
      lastRunAt: null,
      isActive: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.deps.recurring.create(recurring);
    if (!created.ok) return created;
    return ok(toRecurringJournalDto(created.value));
  }
}
