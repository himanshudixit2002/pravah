import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { DecideReturnInputSchema, type DecideReturnInput } from '../contracts/commands';
import { type ReturnRequestDto } from '../contracts/order-dto';
import { businessActor, writeMeta } from './access';
import { type OrdersFulfillmentDeps } from './deps';
import { toReturnDto } from './dto';
import { loadReturn } from './load-return';
import { parseInput } from './validate';

/** The business accepts a return request; completing it refunds and restocks. */
export class ApproveReturnUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'orders' | 'returns'>) {}

  async execute(input: DecideReturnInput, ctx: ActorContext): AsyncResult<ReturnRequestDto> {
    const parsed = parseInput(DecideReturnInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadReturn(this.deps, ctx, parsed.value.returnId);
    if (!loaded.ok) return loaded;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const { request } = loaded.value;
    const decided = request.approve(user.value, parsed.value.note, ctx.clock.now());
    if (!decided.ok) return decided;
    const saved = await this.deps.returns.decide(request, writeMeta(ctx, businessActor(ctx)));
    return saved.ok ? ok(toReturnDto(saved.value)) : saved;
  }
}
