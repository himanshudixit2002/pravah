import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { challanMachine } from '../domain/challan';
import { type ChallanDto } from '../contracts/dtos';
import { UpdateChallanStatusInputSchema, type UpdateChallanStatusInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadChallan } from './document-support';
import { toChallanDto } from './dto';
import { parseInput, writeMeta } from './support';

/** Marks a challan delivered, or cancels it with a reason. */
export class UpdateChallanStatusUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'challans'>) {}

  async execute(input: UpdateChallanStatusInput, ctx: ActorContext): AsyncResult<ChallanDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateChallanStatusInputSchema, input);
    if (!parsed.ok) return parsed;
    const challan = await loadChallan(this.deps, ctx, orgId.value, parsed.value.challanId);
    if (!challan.ok) return challan;
    const v = parsed.value;
    const allowed = challanMachine.transition(challan.value.status, v.action === 'deliver' ? 'deliver' : 'cancel');
    if (!allowed.ok) return allowed;
    const moved = await this.deps.challans.transition(
      orgId.value,
      challan.value.id,
      v.action === 'deliver' ? { event: 'deliver' } : { event: 'cancel', reason: v.reason },
      writeMeta(ctx),
    );
    return moved.ok ? ok(toChallanDto(moved.value)) : moved;
  }
}
