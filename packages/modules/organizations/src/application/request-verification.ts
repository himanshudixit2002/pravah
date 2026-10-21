import {
  err,
  ok,
  requireActor,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { VerificationRequest } from '../domain/verification-request';
import { type VerificationRequestDto } from '../contracts/dtos';
import { RequestVerificationInputSchema, type RequestVerificationInput } from '../contracts/inputs';
import { PERMISSIONS, loadOrganization } from './access';
import { type OrganizationsDeps } from './deps';
import { toVerificationDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/**
 * Submits uploaded documents for the verified badge. One pending request at a time; the
 * platform-admin context reviews it and publishes `VerificationDecided`. Publishes
 * `VerificationRequested`.
 */
export class RequestVerificationUseCase {
  constructor(
    private readonly deps: Pick<
      OrganizationsDeps,
      'organizations' | 'verifications' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(
    input: RequestVerificationInput,
    ctx: ActorContext,
  ): AsyncResult<VerificationRequestDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.manage);
    if (!allowed.ok) return allowed;
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(RequestVerificationInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = await loadOrganization(this.deps.organizations, ctx);
    if (!org.ok) return org;
    if (org.value.isVerified) return err(OrganizationErrors.AlreadyVerified());
    const pending = await this.deps.verifications.findPending(org.value.id);
    if (!pending.ok) return pending;
    if (pending.value !== null)
      return err(OrganizationErrors.VerificationPending({ requestId: pending.value.id }));
    const request = VerificationRequest.create({
      id: this.deps.ids.next(),
      organizationId: org.value.id,
      documentFileIds: parsed.value.documentFileIds,
      notes: parsed.value.notes,
      requestedBy: actor.value,
      now: ctx.clock.now(),
    });
    if (!request.ok) return request;
    const created = await this.deps.verifications.create(request.value);
    if (!created.ok) return created;
    await publishFrom(this.deps.publisher, this.deps.ids, ctx, [request.value]);
    return ok(toVerificationDto(created.value));
  }
}
