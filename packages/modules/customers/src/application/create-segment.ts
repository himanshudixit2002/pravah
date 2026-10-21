import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { toSegmentDto } from './dto';
import { parseInput } from './parse-input';
import { Segment } from '../domain/segment';
import { CreateSegmentInputSchema, type CreateSegmentInput, type SegmentDto } from '../contracts';

export class CreateSegmentUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: CreateSegmentInput, ctx: ActorContext): AsyncResult<SegmentDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsed = parseInput(CreateSegmentInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const segment = Segment.create({
      id: asId(this.deps.ids.next()),
      organizationId: access.value,
      name: input.name,
      conditions: input.conditions,
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!segment.ok) return segment;
    const inserted = await this.deps.segments.insert(segment.value);
    return inserted.ok ? ok(toSegmentDto(segment.value)) : inserted;
  }
}
