import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import { decideCase, moderationEvents, validateDecision } from '../../domain/moderation';
import {
  DecideModerationInputSchema,
  type DecideModerationInput,
  type ModerationDecisionDto,
} from '../../contracts/moderation';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toModerationCaseDto } from '../dto';
import { eventIdOf, publishAll, stampEvents } from '../events';
import { parseInput } from '../validate';

/**
 * Decides a report (and every other open report about the same content). The owning module's
 * registered handler applies the flags first, so a failure leaves the case open to retry; then the
 * decision is recorded with its audit entry, and for reviews `ReviewModerated` goes out.
 */
export class DecideModerationUseCase {
  constructor(
    private readonly deps: Pick<
      PlatformAdminDeps,
      'moderation' | 'moderationActions' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(
    input: DecideModerationInput,
    ctx: ActorContext,
  ): AsyncResult<ModerationDecisionDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(DecideModerationInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.moderation.findById(parsed.value.caseId);
    if (!found.ok) return found;
    if (found.value === null) {
      return err(PlatformAdminErrors.ModerationCaseNotFound({ caseId: parsed.value.caseId }));
    }
    const decision = validateDecision(parsed.value);
    if (!decision.ok) return decision;
    const at = ctx.clock.now();
    const decided = decideCase(found.value, decision.value, admin.value, at);
    if (!decided.ok) return decided;
    const dispatched = await this.deps.moderationActions.dispatch(
      {
        caseId: found.value.id,
        subjectType: found.value.subjectType,
        subjectId: found.value.subjectId,
        organizationId: found.value.organizationId,
        outcome: decision.value.outcome,
        action: decision.value.action,
        note: decision.value.note,
        decidedBy: admin.value,
        decidedAt: at,
      },
      ctx,
    );
    if (!dispatched.ok) return dispatched;
    const envelopes = stampEvents(
      moderationEvents(decided.value, decision.value, admin.value),
      ctx,
      this.deps.ids,
      found.value.organizationId,
    );
    const saved = await this.deps.moderation.decide(
      decided.value,
      decision.value,
      writeMeta(ctx, admin.value, eventIdOf(envelopes, 'ReviewModerated')),
    );
    if (!saved.ok) return saved;
    await publishAll(this.deps.publisher, envelopes);
    return ok({
      case: toModerationCaseDto(saved.value.decided),
      closedReports: saved.value.closedReports,
      appliedByHandler: dispatched.value.handled,
    });
  }
}
