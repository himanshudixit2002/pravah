import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { AccountingErrors } from '../domain/errors';
import { type PeriodId } from '../domain/ids';
import { transitionPeriod } from '../domain/period';
import { LockPeriodInputSchema, type LockPeriodInput, type PeriodDto } from '../contracts/periods';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toPeriodDto } from './dto';
import { periodLockedEvent, periodUnlockedEvent, publishAll } from './events';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'periods' | 'publisher' | 'ids' | 'entitlements'>;

async function changeLock(
  deps: Deps,
  input: LockPeriodInput,
  ctx: ActorContext,
  event: 'lock' | 'unlock',
): AsyncResult<PeriodDto> {
  const orgId = await authorizeCommand(deps, ctx, PERMISSIONS.lockPeriod, FEATURES.full);
  if (!orgId.ok) return orgId;
  // A lock is a person's decision: the audit trail records who locked or reopened the books.
  const actor = requireActor(ctx);
  if (!actor.ok) return actor;
  const parsed = parseInput(LockPeriodInputSchema, input);
  if (!parsed.ok) return parsed;
  const found = await deps.periods.findPeriod(orgId.value, parsed.value.periodId as PeriodId);
  if (!found.ok) return found;
  const period = found.value;
  if (period === null)
    return err(AccountingErrors.PeriodNotFound({ periodId: parsed.value.periodId }));
  const moved = transitionPeriod(period.status, event);
  if (!moved.ok) return moved;
  if (event === 'unlock') {
    // A closed year's result already sits in retained earnings: reopening a month would let the
    // P&L drift from it, so its periods stay locked.
    const year = await deps.periods.findFiscalYear(orgId.value, period.fiscalYearId);
    if (!year.ok) return year;
    if (year.value?.status === 'closed')
      return err(AccountingErrors.FiscalYearClosed({ fiscalYearId: period.fiscalYearId }));
  }
  const options = { by: actor.value, at: ctx.clock.now(), correlationId: ctx.correlationId };
  const saved =
    event === 'lock'
      ? await deps.periods.lock(period, options)
      : await deps.periods.unlock(period, options);
  if (!saved.ok) return saved;
  const meta = {
    ids: deps.ids,
    clock: ctx.clock,
    actorId: ctx.actorId,
    correlationId: ctx.correlationId,
  };
  await publishAll(deps.publisher, [
    event === 'lock'
      ? periodLockedEvent(saved.value, meta)
      : periodUnlockedEvent(saved.value, meta),
  ]);
  return ok(toPeriodDto(saved.value));
}

/**
 * `period.lock` (`accounting.full`): a locked period refuses new postings (checked here and by a
 * database trigger). Emits `PeriodLocked`.
 */
export class LockPeriodUseCase {
  constructor(private readonly deps: Deps) {}

  execute(input: LockPeriodInput, ctx: ActorContext): AsyncResult<PeriodDto> {
    return changeLock(this.deps, input, ctx, 'lock');
  }
}

/** Reopens a locked period of an open fiscal year for adjustments. Emits `PeriodUnlocked`. */
export class UnlockPeriodUseCase {
  constructor(private readonly deps: Deps) {}

  execute(input: LockPeriodInput, ctx: ActorContext): AsyncResult<PeriodDto> {
    return changeLock(this.deps, input, ctx, 'unlock');
  }
}
