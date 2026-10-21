import { err, ok, requirePlatformAdmin, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type ClosureRequestDto } from '../contracts/dtos';
import { CompleteClosureInputSchema, type CompleteClosureInput } from '../contracts/inputs';
import { type OrganizationsDeps } from './deps';
import { toClosureDto } from './dto';
import { parseInput } from './validate';

/**
 * Worker / platform-admin side: the data export finished, attach the file and close the
 * organization (`status -> closed`) atomically.
 */
export class CompleteClosureUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'closures'>) {}

  async execute(input: CompleteClosureInput, ctx: ActorContext): AsyncResult<ClosureRequestDto> {
    const allowed = requirePlatformAdmin(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(CompleteClosureInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.closures.findById(parsed.value.requestId);
    if (!found.ok) return found;
    if (found.value === null)
      return err(OrganizationErrors.ClosureRequestNotFound({ requestId: parsed.value.requestId }));
    const completed = found.value.complete(parsed.value.exportFileId, ctx.clock.now());
    if (!completed.ok) return completed;
    const saved = await this.deps.closures.complete(found.value);
    if (!saved.ok) return saved;
    return ok(toClosureDto(saved.value));
  }
}
