import { asId, ok, type ActorContext, type AsyncResult, type DomainError } from '@pravah/kernel';
import { DrawCommandInputSchema, type DrawCommandInput, type DrawDto } from '../contracts/draws';
import { type Draw } from '../domain/draw/draw';
import { toTicket } from '../domain/draw/entry';
import { entryListHash } from '../domain/draw/fairness';
import { checkVersion, loadDraw, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toDrawDto } from './dto';
import { publishFrom } from './events';
import { parseInput, withRetries } from './validate';

const retryable = (e: DomainError) => e.code === 'DRAW_ENTRY_LIST_MISMATCH';

/**
 * Closes entries and publishes the entry list hash (`draw.manage`, or the scheduler at `entriesCloseAt`).
 * Takes every eligible entry attached to the draw or waiting unassigned in its campaign, hashes the
 * canonical list, and lets SQL assign exactly those entries and recompute the hash. An entry that
 * changed in between (voided) makes SQL refuse; the use case recomputes and tries again.
 * Emits `DrawScheduled` with both commitments.
 */
export class CommitDrawUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'draws' | 'entries' | 'publisher' | 'ids' | 'config'
    >,
  ) {}

  async execute(input: DrawCommandInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DrawCommandInputSchema, input);
    if (!parsed.ok) return parsed;
    const drawId = asId<'DrawId'>(parsed.value.drawId);
    const committed = await withRetries(this.deps.config.writeRetries, retryable, async () => {
      const draw = await loadDraw(this.deps, orgId.value, drawId);
      if (!draw.ok) return draw;
      const version = checkVersion(draw.value.version, parsed.value.expectedVersion, 'draw');
      if (!version.ok) return version;
      return this.commitLoaded(draw.value, ctx);
    });
    if (!committed.ok) return committed;
    return ok(toDrawDto(committed.value));
  }

  /** For the scheduler: commits a draw it already loaded (retrying on a moved entry list). */
  async commitFor(draw: Draw, ctx: ActorContext): AsyncResult<Draw> {
    let current = draw;
    return withRetries(this.deps.config.writeRetries, retryable, async () => {
      const result = await this.commitLoaded(current, ctx);
      if (!result.ok) {
        const reloaded = await loadDraw(this.deps, draw.organizationId, draw.id);
        if (reloaded.ok) current = reloaded.value;
      }
      return result;
    });
  }

  private async commitLoaded(draw: Draw, ctx: ActorContext): AsyncResult<Draw> {
    const now = ctx.clock.now();
    const candidates = await this.deps.entries.commitCandidates(draw, now);
    if (!candidates.ok) return candidates;
    const tickets = candidates.value.map((e) => toTicket(e, draw.id));
    const expected = draw.version;
    const committed = draw.commit(entryListHash(tickets), tickets.length, now);
    if (!committed.ok) return committed;
    const saved = await this.deps.draws.commit(
      draw,
      candidates.value.map((e) => e.id),
      expected,
    );
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [draw]);
    return ok(saved.value);
  }
}
