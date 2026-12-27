import {
  CommonErrors,
  asId,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Result,
  type DomainError,
} from '@pravah/kernel';
import {
  DrawCommandInputSchema,
  type DrawCommandInput,
  type DrawRunResultDto,
} from '../contracts/draws';
import { type Draw, type DrawResultRow } from '../domain/draw/draw';
import { buildDrawProof } from '../domain/draw/proof';
import { runDraw, type DrawOutcome } from '../domain/draw/run-draw';
import { tierByNo } from '../domain/draw/tiers';
import { EngagementErrors } from '../domain/errors';
import { type DrawRunState } from '../domain/ports';
import { type Prize } from '../domain/prize';
import { Winner } from '../domain/winner';
import { checkVersion, loadDraw, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toDrawDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

type RunDeps = Pick<
  EngagementDeps,
  | 'draws'
  | 'entries'
  | 'secrets'
  | 'prizes'
  | 'entropy'
  | 'invoiceEligibility'
  | 'proofPublisher'
  | 'publisher'
  | 'ids'
  | 'logger'
>;

/**
 * Runs a committed draw (`draw.run`, or the scheduler at the announced time) and resumes a running one.
 *
 * 1. Start: re-check eligibility (entries whose invoice was voided since commit are excluded and keep
 *    `status = ineligible`), freeze participants. Idempotent.
 * 2. Reveal the seed (server-only vault), read the announced entropy, run the pure `runDraw`.
 * 3. Award prize stock and announce winners; alternates keep reserved winner ids.
 * 4. SQL re-validates seed, entropy and hashes, then stores results, winners and the proof atomically
 *    (`DrawCompleted`, `WinnerAnnounced`). The proof is also published as a file.
 */
export class RunDrawUseCase {
  constructor(private readonly deps: RunDeps) {}

  async execute(input: DrawCommandInput, ctx: ActorContext): AsyncResult<DrawRunResultDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawRun);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DrawCommandInputSchema, input);
    if (!parsed.ok) return parsed;
    const draw = await loadDraw(this.deps, orgId.value, asId(parsed.value.drawId));
    if (!draw.ok) return draw;
    const version = checkVersion(draw.value.version, parsed.value.expectedVersion, 'draw');
    if (!version.ok) return version;
    return this.runFor(draw.value, ctx);
  }

  /** For the scheduler and for resuming: runs a draw it already loaded. */
  async runFor(draw: Draw, ctx: ActorContext): AsyncResult<DrawRunResultDto> {
    if (draw.status === 'completed') return this.summaryOf(draw);
    const started = await this.start(draw, ctx);
    if (!started.ok) return started;
    const running = started.value.draw;
    const state = started.value.state;
    const seed = await this.deps.secrets.reveal(running.id);
    if (!seed.ok) return seed;
    const entropy = await this.deps.entropy.valueFor(running);
    if (!entropy.ok) return entropy;
    if (entropy.value !== running.entropy.value) {
      return err(EngagementErrors.DrawEntropyMismatch({ announced: running.entropy.value }));
    }
    const tickets = state.participants.map((p) => ({
      entryId: p.entryId,
      participantKey: p.participantKey,
      weight: p.weight,
    }));
    const outcome = runDraw({
      entries: tickets,
      serverSeed: seed.value,
      entropy: entropy.value,
      tiers: running.tierSpecs(),
      onePrizePerParticipant: running.onePrizePerCustomer,
    });
    if (!outcome.ok) return outcome;
    const results = this.resultRows(outcome.value, state);
    if (!results.ok) return results;
    const now = ctx.clock.now();
    const winners = await this.announce(running, results.value, now);
    if (!winners.ok) return winners;
    const completed = running.complete(results.value, state.participants.length, now);
    if (!completed.ok) return completed;
    const proof = buildDrawProof({
      drawId: running.id,
      serverSeed: seed.value,
      entropy: entropy.value,
      tiers: running.tierSpecs(),
      onePrizePerParticipant: running.onePrizePerCustomer,
      entries: tickets,
      excluded: state.excluded.map((e) => ({
        entryId: e.entryId,
        participantKey: e.participantKey,
        weight: e.weight,
        reason: e.reason,
      })),
      entryListHash: outcome.value.entryListHash,
      digest: outcome.value.digest,
      results: outcome.value.results,
      algorithmVersion: outcome.value.algorithmVersion,
    });
    const saved = await this.deps.draws.complete(running, {
      seed: seed.value,
      proof,
      results: results.value,
      winners: winners.value,
    });
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [running, ...winners.value]);
    const file = await this.deps.proofPublisher.publish(running.organizationId, proof);
    if (!file.ok) {
      // The proof is already public in `draw_proofs`; the downloadable copy can be published again.
      this.deps.logger.warn('draw proof file not published', {
        drawId: running.id,
        code: file.error.code,
      });
    }
    return ok(this.summary(saved.value, results.value, outcome.value.unfilled.length));
  }

  private async start(
    draw: Draw,
    ctx: ActorContext,
  ): AsyncResult<{ readonly draw: Draw; readonly state: DrawRunState }> {
    if (draw.status === 'running') return this.deps.draws.start(draw, [], draw.version);
    if (draw.status !== 'committed') {
      return err(CommonErrors.InvalidStateTransition({ from: draw.status, event: 'start' }));
    }
    const expected = draw.version;
    const invoiceIds = await this.deps.entries.invoiceIdsForDraw(draw.organizationId, draw.id);
    if (!invoiceIds.ok) return invoiceIds;
    const voided = await this.deps.invoiceEligibility.voidedAmong(
      draw.organizationId,
      invoiceIds.value,
    );
    if (!voided.ok) return voided;
    const started = draw.start(ctx.clock.now());
    if (!started.ok) return started;
    return this.deps.draws.start(draw, [...voided.value], expected);
  }

  private resultRows(
    outcome: DrawOutcome,
    state: DrawRunState,
  ): Result<DrawResultRow[], DomainError> {
    const byEntry = new Map(state.participants.map((p) => [p.entryId as string, p]));
    const rows: DrawResultRow[] = [];
    for (const r of outcome.results) {
      const participant = byEntry.get(r.entryId);
      if (!participant) return err(EngagementErrors.DrawResultsInvalid({ entryId: r.entryId }));
      rows.push({
        rank: r.rank,
        entryId: participant.entryId,
        customerId: participant.customerId,
        tierNo: r.tierNo,
        isAlternate: r.isAlternate,
        winnerId: this.deps.ids.next<'WinnerId'>(),
      });
    }
    return ok(rows);
  }

  private async announce(
    draw: Draw,
    results: readonly DrawResultRow[],
    now: Date,
  ): AsyncResult<Winner[]> {
    const prizes = await this.deps.prizes.findByIds(
      draw.organizationId,
      draw.tiers.map((t) => t.prizeId),
    );
    if (!prizes.ok) return prizes;
    const byId = new Map<string, Prize>(prizes.value.map((p) => [p.id, p]));
    const winners: Winner[] = [];
    for (const row of results.filter((r) => !r.isAlternate)) {
      const tier = tierByNo(draw.tiers, row.tierNo);
      const prize = tier ? byId.get(tier.prizeId) : undefined;
      if (!tier || !prize) return err(EngagementErrors.PrizeNotFound({ tierNo: row.tierNo }));
      const awarded = prize.award(1, now);
      if (!awarded.ok) return awarded;
      winners.push(
        Winner.announce({
          id: row.winnerId,
          organizationId: draw.organizationId,
          drawId: draw.id,
          playId: null,
          customerId: row.customerId,
          prize,
          tierNo: row.tierNo,
          announcedAt: now,
        }),
      );
    }
    return ok(winners);
  }

  private async summaryOf(draw: Draw): AsyncResult<DrawRunResultDto> {
    const results = await this.deps.draws.results(draw.organizationId, draw.id);
    if (!results.ok) return results;
    return ok(this.summary(draw, results.value, 0));
  }

  private summary(
    draw: Draw,
    results: readonly DrawResultRow[],
    unfilled: number,
  ): DrawRunResultDto {
    return {
      draw: toDrawDto(draw),
      winners: results.filter((r) => !r.isAlternate).length,
      alternates: results.filter((r) => r.isAlternate).length,
      unfilledPositions: unfilled,
      verificationPath: `/draws/${draw.id}/verify`,
    };
  }
}
