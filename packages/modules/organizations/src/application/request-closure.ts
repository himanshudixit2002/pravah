import {
  CommonErrors,
  err,
  ok,
  requireActor,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { ClosureRequest } from '../domain/closure-request';
import { OrganizationErrors } from '../domain/errors';
import { type ClosureRequestDto } from '../contracts/dtos';
import { RequestClosureInputSchema, type RequestClosureInput } from '../contracts/inputs';
import { PERMISSIONS, loadOrganization } from './access';
import { type OrganizationsDeps } from './deps';
import { toClosureDto } from './dto';
import { parseInput } from './validate';

/**
 * Starts account closure: a request is recorded, `closure_requested_at` is stamped on the
 * organization and the export job picks it up. The organization closes when the export completes
 * (`CompleteClosureUseCase`). Emits nothing new.
 */
export class RequestClosureUseCase {
  constructor(
    private readonly deps: Pick<OrganizationsDeps, 'organizations' | 'closures' | 'ids'>,
  ) {}

  async execute(input: RequestClosureInput, ctx: ActorContext): AsyncResult<ClosureRequestDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.close);
    if (!allowed.ok) return allowed;
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(RequestClosureInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = await loadOrganization(this.deps.organizations, ctx);
    if (!org.ok) return org;
    if (org.value.isClosed) return err(OrganizationErrors.OrganizationClosed());
    if (parsed.value.confirmSlug !== org.value.props.slug) {
      return err(
        CommonErrors.ValidationFailed({
          field: 'confirmSlug',
          reason: 'does not match the organization address',
        }),
      );
    }
    const pending = await this.deps.closures.findPending(org.value.id);
    if (!pending.ok) return pending;
    if (pending.value !== null)
      return err(OrganizationErrors.ClosureAlreadyRequested({ requestId: pending.value.id }));
    const request = ClosureRequest.create({
      id: this.deps.ids.next(),
      organizationId: org.value.id,
      requestedBy: actor.value,
      now: ctx.clock.now(),
    });
    const created = await this.deps.closures.create(request);
    if (!created.ok) return created;
    return ok(toClosureDto(created.value));
  }
}
