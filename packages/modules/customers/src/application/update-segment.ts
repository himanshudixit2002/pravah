import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toSegmentDto } from './dto';
import { parseInput } from './parse-input';
import { CustomerErrors } from '../domain/errors';
import { UpdateSegmentInputSchema, type SegmentDto, type UpdateSegmentInput } from '../contracts';

export class UpdateSegmentUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: UpdateSegmentInput, ctx: ActorContext): AsyncResult<SegmentDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(UpdateSegmentInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const found = await this.deps.segments.findById(access.value, asId(input.segmentId));
    if (!found.ok) return found;
    if (found.value === null)
      return err(CustomerErrors.SegmentNotFound({ segmentId: input.segmentId }));
    if (found.value.version !== input.version) {
      return err(
        CommonErrors.Conflict({ segmentId: input.segmentId, expectedVersion: input.version }),
      );
    }
    const updated = found.value.update(
      {
        name: input.name,
        ...(input.conditions === undefined ? {} : { conditions: input.conditions }),
      },
      ctx.clock.now(),
    );
    if (!updated.ok) return updated;
    const saved = await this.deps.segments.save(found.value);
    return saved.ok ? ok(toSegmentDto(saved.value)) : saved;
  }
}
