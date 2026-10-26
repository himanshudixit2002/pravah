import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import { decideVerification } from '../../domain/verification';
import {
  DecideVerificationInputSchema,
  type DecideVerificationInput,
  type VerificationRequestDto,
} from '../../contracts/verification';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toVerificationDto } from '../dto';
import { eventIdOf, publishAll, stampEvents } from '../events';
import { parseInput } from '../validate';

/**
 * Approves or rejects a verified-badge request. Emits `VerificationDecided` (and
 * `OrganizationVerified` on approval); the organizations context stamps `verified_at` when it
 * consumes them, and the audit entry is written with the decision (ADR-0128).
 */
export class DecideVerificationUseCase {
  constructor(
    private readonly deps: Pick<PlatformAdminDeps, 'verifications' | 'publisher' | 'ids'>,
  ) {}

  async execute(
    input: DecideVerificationInput,
    ctx: ActorContext,
  ): AsyncResult<VerificationRequestDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(DecideVerificationInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.verifications.findById(parsed.value.requestId);
    if (!found.ok) return found;
    if (found.value === null) {
      return err(PlatformAdminErrors.VerificationNotFound({ requestId: parsed.value.requestId }));
    }
    const outcome = decideVerification(
      found.value,
      parsed.value.decision,
      parsed.value.reason,
      admin.value,
      ctx.clock.now(),
    );
    if (!outcome.ok) return outcome;
    const envelopes = stampEvents(
      outcome.value.events,
      ctx,
      this.deps.ids,
      found.value.organizationId,
    );
    const saved = await this.deps.verifications.decide(
      outcome.value.decided,
      writeMeta(ctx, admin.value, eventIdOf(envelopes, 'VerificationDecided')),
    );
    if (!saved.ok) return saved;
    await publishAll(this.deps.publisher, envelopes);
    return ok(toVerificationDto(saved.value));
  }
}
