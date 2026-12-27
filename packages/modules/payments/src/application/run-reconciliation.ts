import { Money, ok, type ActorContext, type AsyncResult, type DomainError } from '@pravah/kernel';
import { type ReconciliationResultDto } from '../contracts/dtos';
import { RunReconciliationInputSchema } from '../contracts/inputs';
import {
  dayWindow,
  previousDay,
  reconcile,
  type ReconciliationRun,
} from '../domain/reconciliation';
import { requireOperator } from './access';
import { parseInput, type PaymentsDeps } from './deps';
import { toRunDto } from './dto';

export const RECONCILIATION_JOB = 'payment_reconciliation';
const CURRENCY = 'INR';

/**
 * Daily job: for one day (yesterday in IST by default) fetch the platform account's payments from
 * the gateway, compare them with our captured payments and the sales receipts, store the run and its
 * mismatches, and sync that day's settlements. Every run is recorded through `JobRunRecorder`
 * (platform-admin's `RecordJobRun`). Re-running a day replaces its mismatches.
 */
export class RunReconciliationUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<ReconciliationResultDto> {
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const input = parseInput(RunReconciliationInputSchema, raw);
    if (!input.ok) return input;
    const offset = this.deps.config.timezoneOffsetMinutes;
    const startedAt = ctx.clock.now();
    const runDate = input.value.runDate ?? previousDay(startedAt, offset);
    const provider = this.deps.gateways.provider;
    const meta = { runDate, provider };
    const jobRun = await this.deps.jobs.start(RECONCILIATION_JOB, meta);
    if (!jobRun.ok) return jobRun;
    const outcome = await this.reconcileDay(runDate, offset, startedAt, ctx);
    if (!outcome.ok) {
      await this.saveFailedRun(runDate, startedAt, outcome.error, ctx);
      await this.deps.jobs.finish(
        jobRun.value,
        RECONCILIATION_JOB,
        'failed',
        outcome.error.message,
        meta,
      );
      return outcome;
    }
    await this.deps.jobs.finish(jobRun.value, RECONCILIATION_JOB, 'ok', null, {
      ...meta,
      mismatches: outcome.value.run.mismatches,
      settlements: outcome.value.settlementsSynced,
    });
    return outcome;
  }

  private async reconcileDay(
    runDate: string,
    offset: number,
    startedAt: Date,
    ctx: ActorContext,
  ): AsyncResult<ReconciliationResultDto> {
    const window = dayWindow(runDate, offset);
    const gateway = this.deps.gateways.platform();
    const provider = gateway.provider;
    const gatewayPayments = await gateway.listPayments(window);
    if (!gatewayPayments.ok) return gatewayPayments;
    const ledger = await this.deps.ledger.entries(provider, window);
    if (!ledger.ok) return ledger;
    const summary = reconcile({
      gateway: gatewayPayments.value,
      ledger: ledger.value,
      currency: CURRENCY,
      now: ctx.clock.now(),
    });
    const meta = { actorId: ctx.actorId, correlationId: ctx.correlationId };
    const run: ReconciliationRun = {
      id: this.deps.ids.next<'ReconciliationRunId'>(),
      runDate,
      provider,
      status: 'completed',
      gatewayCount: summary.gatewayCount,
      ledgerCount: summary.ledgerCount,
      gatewayTotal: summary.gatewayTotal,
      ledgerTotal: summary.ledgerTotal,
      mismatchCount: summary.mismatches.length,
      error: null,
      startedAt,
      finishedAt: ctx.clock.now(),
    };
    const saved = await this.deps.reconciliation.save(run, summary.mismatches, meta);
    if (!saved.ok) return saved;
    const settlements = await gateway.listSettlements(window);
    if (!settlements.ok) return settlements;
    const synced = await this.deps.settlements.upsert(provider, null, settlements.value, meta);
    if (!synced.ok) return synced;
    return ok({ run: toRunDto(saved.value), settlementsSynced: synced.value });
  }

  /** A failed day is still recorded, so the admin console shows it instead of silence. */
  private async saveFailedRun(
    runDate: string,
    startedAt: Date,
    error: DomainError,
    ctx: ActorContext,
  ): Promise<void> {
    const zero = Money.zero(CURRENCY);
    const saved = await this.deps.reconciliation.save(
      {
        id: this.deps.ids.next<'ReconciliationRunId'>(),
        runDate,
        provider: this.deps.gateways.provider,
        status: 'failed',
        gatewayCount: 0,
        ledgerCount: 0,
        gatewayTotal: zero,
        ledgerTotal: zero,
        mismatchCount: 0,
        error: `${error.code}: ${error.message}`,
        startedAt,
        finishedAt: ctx.clock.now(),
      },
      [],
      { actorId: ctx.actorId, correlationId: ctx.correlationId },
    );
    if (!saved.ok) ctx.logger.error('could not record a failed reconciliation run', { runDate });
  }
}
