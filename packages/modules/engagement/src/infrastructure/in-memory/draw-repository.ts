import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Page,
  type Result,
} from '@pravah/kernel';
import { Draw, type DrawResultRow } from '../../domain/draw/draw';
import { toTicket } from '../../domain/draw/entry';
import { entryListHash, isSeedHex, seedCommitment } from '../../domain/draw/fairness';
import { verifyDrawDetailed } from '../../domain/draw/proof';
import { EngagementErrors } from '../../domain/errors';
import { type DrawEntryId, type DrawId, type InvoiceId } from '../../domain/ids';
import {
  type DrawCompletion,
  type DrawListQuery,
  type DrawRepository,
  type DrawRunState,
  type DrawSecretVault,
  type ExcludedParticipant,
} from '../../domain/ports';
import { newestFirstPage } from '../cursor';
import { type InMemoryEngagementStore } from './store';

/** In-memory mirror of the draw SQL functions, including every check they make. */
export class InMemoryDrawRepository implements DrawRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  private stale(draw: Draw, expectedVersion: number): Result<never, DomainError> | null {
    const stored = this.store.draws.get(draw.id);
    if (stored?.organizationId !== draw.organizationId)
      return err(EngagementErrors.DrawNotFound({ drawId: draw.id }));
    if (stored.version !== expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'draw',
          actual: stored.version,
          expected: expectedVersion,
        }),
      );
    }
    return null;
  }

  private persist(draw: Draw): Draw {
    const stored = this.store.draws.get(draw.id);
    const next = { ...draw.snapshot(), version: (stored?.version ?? 0) + 1 };
    this.store.draws.set(draw.id, next);
    return Draw.rehydrate(next);
  }

  insert(draw: Draw): AsyncResult<void> {
    if (this.store.draws.has(draw.id))
      return Promise.resolve(err(CommonErrors.Conflict({ drawId: draw.id })));
    this.store.draws.set(draw.id, draw.snapshot());
    return Promise.resolve(ok());
  }

  findById(organizationId: OrganizationId, id: DrawId): AsyncResult<Draw | null> {
    const row = this.store.draws.get(id);
    return Promise.resolve(ok(row?.organizationId === organizationId ? Draw.rehydrate(row) : null));
  }

  save(draw: Draw, expectedVersion: number): AsyncResult<Draw> {
    const stale = this.stale(draw, expectedVersion);
    if (stale) return Promise.resolve(stale);
    if (this.store.draws.get(draw.id)?.status !== 'draft') {
      return Promise.resolve(err(EngagementErrors.DrawNotEditable()));
    }
    return Promise.resolve(ok(this.persist(draw)));
  }

  schedule(draw: Draw, seed: string, expectedVersion: number): AsyncResult<Draw> {
    const stale = this.stale(draw, expectedVersion);
    if (stale) return Promise.resolve(stale);
    if (!isSeedHex(seed) || seedCommitment(seed) !== draw.seedCommitmentHash) {
      return Promise.resolve(err(EngagementErrors.DrawSeedMismatch()));
    }
    this.store.secrets.set(draw.id, seed);
    return Promise.resolve(ok(this.persist(draw)));
  }

  commit(draw: Draw, entryIds: readonly DrawEntryId[], expectedVersion: number): AsyncResult<Draw> {
    const stale = this.stale(draw, expectedVersion);
    if (stale) return Promise.resolve(stale);
    const listed = new Set<string>(entryIds);
    const entries = entryIds.map((id) => this.store.entries.get(id));
    const valid = entries.every(
      (e) =>
        e?.organizationId === draw.organizationId &&
        e.status === 'eligible' &&
        (e.drawId === draw.id || (e.drawId === null && e.campaignId === draw.campaignId)),
    );
    const strays = [...this.store.entries.values()].some(
      (e) => e.drawId === draw.id && e.status === 'eligible' && !listed.has(e.id),
    );
    const tickets = entries.flatMap((e) => (e ? [toTicket(e, draw.id)] : []));
    if (!valid || strays || entryListHash(tickets) !== draw.committedEntryListHash) {
      return Promise.resolve(err(EngagementErrors.DrawEntryListMismatch({ drawId: draw.id })));
    }
    for (const [index, e] of entries.entries()) {
      if (!e) continue;
      this.store.entries.set(e.id, {
        ...e,
        drawId: draw.id,
        participantKey: tickets[index]?.participantKey ?? null,
      });
    }
    return Promise.resolve(ok(this.persist(draw)));
  }

  start(
    draw: Draw,
    voidedInvoiceIds: readonly InvoiceId[],
    expectedVersion: number,
  ): AsyncResult<{ readonly draw: Draw; readonly state: DrawRunState }> {
    const stored = this.store.draws.get(draw.id);
    const frozen = this.store.runStates.get(draw.id);
    if (stored?.status === 'running' && frozen) {
      return Promise.resolve(ok({ draw: Draw.rehydrate(stored), state: frozen }));
    }
    const stale = this.stale(draw, expectedVersion);
    if (stale) return Promise.resolve(stale);
    if (stored?.status !== 'committed') {
      return Promise.resolve(
        err(CommonErrors.InvalidStateTransition({ from: stored?.status, event: 'start' })),
      );
    }
    const voided = new Set<string>(voidedInvoiceIds);
    const participants = [];
    const excluded: ExcludedParticipant[] = [];
    for (const e of [...this.store.entries.values()].filter(
      (x) => x.drawId === draw.id && x.participantKey !== null,
    )) {
      const base = {
        entryId: e.id,
        customerId: e.customerId,
        participantKey: e.participantKey ?? '',
        weight: e.weight,
      };
      const voidedNow = e.sourceInvoiceId !== null && voided.has(e.sourceInvoiceId);
      if (e.status === 'ineligible' || voidedNow) {
        excluded.push({ ...base, reason: 'invoice_voided' });
        this.store.entries.set(e.id, {
          ...e,
          status: 'ineligible',
          ineligibleReason: 'invoice_voided',
        });
      } else {
        participants.push(base);
      }
    }
    const state: DrawRunState = { participants, excluded };
    this.store.runStates.set(draw.id, state);
    return Promise.resolve(ok({ draw: this.persist(draw), state }));
  }

  complete(draw: Draw, completion: DrawCompletion): AsyncResult<Draw> {
    const stored = this.store.draws.get(draw.id);
    if (stored?.status === 'completed') return Promise.resolve(ok(Draw.rehydrate(stored)));
    if (stored?.status !== 'running') {
      return Promise.resolve(
        err(CommonErrors.InvalidStateTransition({ from: stored?.status, event: 'complete' })),
      );
    }
    const problem = this.completionProblem(stored.entropy.value, completion, draw);
    if (problem) return Promise.resolve(err(problem));
    const needed = new Map<string, number>();
    for (const w of completion.winners) {
      const prizeId = w.snapshot().prizeId;
      needed.set(prizeId, (needed.get(prizeId) ?? 0) + 1);
    }
    for (const [prizeId, count] of needed) {
      const prize = this.store.prizes.get(prizeId);
      if (!prize || prize.stock < count) {
        return Promise.resolve(
          err(
            EngagementErrors.PrizeStockInsufficient({
              prizeId,
              needed: count,
              stock: prize?.stock ?? 0,
            }),
          ),
        );
      }
    }
    for (const [prizeId, count] of needed) {
      const prize = this.store.prizes.get(prizeId);
      if (prize) this.store.prizes.set(prizeId, { ...prize, stock: prize.stock - count });
    }
    for (const w of completion.winners) this.store.winners.set(w.id, w.snapshot());
    this.store.results.set(draw.id, completion.results);
    this.store.proofs.set(draw.id, {
      organizationId: draw.organizationId,
      proof: completion.proof,
      publishedAt: this.store.clock.now(),
    });
    return Promise.resolve(ok(this.persist(draw)));
  }

  /** The checks `engagement_run_draw` makes before storing anything. */
  private completionProblem(announced: string, completion: DrawCompletion, draw: Draw) {
    const { proof, seed } = completion;
    if (this.store.secrets.get(draw.id) !== seed || proof.serverSeed !== seed) {
      return EngagementErrors.DrawSeedMismatch();
    }
    if (proof.entropy !== announced) return EngagementErrors.DrawEntropyMismatch();
    const state = this.store.runStates.get(draw.id);
    const participants = new Set<string>(state?.participants.map((p) => p.entryId) ?? []);
    if (
      proof.entries.length !== participants.size ||
      proof.entries.some((e) => !participants.has(e.entryId))
    ) {
      return EngagementErrors.DrawEntryListMismatch();
    }
    const verdict = verifyDrawDetailed(proof, {
      seedCommitmentHash: draw.seedCommitmentHash,
      committedEntryListHash: draw.committedEntryListHash,
    });
    if (!verdict.valid) return EngagementErrors.DrawResultsInvalid({ checks: verdict.checks });
    const rows: readonly DrawResultRow[] = completion.results;
    if (
      rows.length !== proof.results.length ||
      rows.some((r, i) => proof.results[i]?.entryId !== r.entryId)
    ) {
      return EngagementErrors.DrawResultsInvalid({ reason: 'results differ from the proof' });
    }
    return null;
  }

  cancel(draw: Draw, expectedVersion: number): AsyncResult<Draw> {
    const stale = this.stale(draw, expectedVersion);
    if (stale) return Promise.resolve(stale);
    for (const e of this.store.entries.values()) {
      if (e.drawId === draw.id && e.status === 'eligible') {
        this.store.entries.set(e.id, { ...e, drawId: null, participantKey: null });
      }
    }
    return Promise.resolve(ok(this.persist(draw)));
  }

  list(query: DrawListQuery): AsyncResult<Page<Draw>> {
    const rows = [...this.store.draws.values()].filter(
      (d) =>
        d.organizationId === query.organizationId &&
        (query.status === undefined || d.status === query.status) &&
        (query.campaignId === undefined || d.campaignId === query.campaignId),
    );
    const page = newestFirstPage(rows, query.page.limit, query.page.cursor, (d) => ({
      at: d.createdAt,
      id: d.id,
    }));
    if (!page.ok) return Promise.resolve(page);
    return Promise.resolve(
      ok({
        items: page.value.items.map((d) => Draw.rehydrate(d)),
        nextCursor: page.value.nextCursor,
      }),
    );
  }

  listDue(now: Date, limit: number): AsyncResult<Draw[]> {
    const due = [...this.store.draws.values()].filter(
      (d) =>
        (d.status === 'scheduled' && d.entriesCloseAt.getTime() <= now.getTime()) ||
        (d.status === 'committed' &&
          d.mode === 'scheduled' &&
          d.scheduledAt.getTime() <= now.getTime()) ||
        d.status === 'running',
    );
    return Promise.resolve(
      ok(
        due
          .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
          .slice(0, limit)
          .map((d) => Draw.rehydrate(d)),
      ),
    );
  }

  results(organizationId: OrganizationId, drawId: DrawId): AsyncResult<DrawResultRow[]> {
    const draw = this.store.draws.get(drawId);
    if (draw?.organizationId !== organizationId) return Promise.resolve(ok([]));
    return Promise.resolve(ok([...(this.store.results.get(drawId) ?? [])]));
  }
}

/** The vault reveals a seed only once its draw is running or completed, like `engagement_draw_secret`. */
export class InMemoryDrawSecretVault implements DrawSecretVault {
  constructor(private readonly store: InMemoryEngagementStore) {}

  reveal(drawId: DrawId): AsyncResult<string> {
    const status = this.store.draws.get(drawId)?.status;
    const seed = this.store.secrets.get(drawId);
    if ((status !== 'running' && status !== 'completed') || seed === undefined) {
      return Promise.resolve(err(EngagementErrors.DrawSecretUnavailable({ drawId })));
    }
    return Promise.resolve(ok(seed));
  }
}
