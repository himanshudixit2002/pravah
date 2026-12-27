import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { localDate } from '../domain/dates';
import { type RecurringInvoiceDto } from '../contracts/dtos';
import { SetRecurringStatusInputSchema, type SetRecurringStatusInput } from '../contracts/document-inputs';
import { PERMISSIONS, checkVersion, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadRecurring } from './document-support';
import { toRecurringDto } from './dto';
import { parseInput, writeMeta } from './support';

/** Pauses or resumes a recurring invoice (resuming skips the runs missed while paused). */
export class SetRecurringStatusUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'recurring' | 'settings'>) {}

  async execute(input: SetRecurringStatusInput, ctx: ActorContext): AsyncResult<RecurringInvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SetRecurringStatusInputSchema, input);
    if (!parsed.ok) return parsed;
    const recurring = await loadRecurring(this.deps, orgId.value, parsed.value.recurringInvoiceId);
    if (!recurring.ok) return recurring;
    const version = checkVersion(recurring.value.snapshot().version, parsed.value.expectedVersion, 'recurring invoice');
    if (!version.ok) return version;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const now = ctx.clock.now();
    const changed =
      parsed.value.action === 'pause'
        ? recurring.value.pause(now)
        : recurring.value.resume(localDate(now, settings.value.timezone), now);
    if (!changed.ok) return changed;
    const saved = await this.deps.recurring.save(recurring.value, parsed.value.expectedVersion, writeMeta(ctx));
    return saved.ok ? ok(toRecurringDto(saved.value)) : saved;
  }
}
