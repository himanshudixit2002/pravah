import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { toPlanDto } from '../contracts/mappers';
import { type PlanDto } from '../contracts/schemas';
import { type PlanRepository } from '../domain/ports';
import { parseInput } from './deps';

export const ListPlansInputSchema = z.object({
  /** Platform admins may list retired (non-public) plans too. */
  includeHidden: z.boolean().default(false),
});
export type ListPlansInput = z.input<typeof ListPlansInputSchema>;

/** Public plans for sign-up and upgrade pages; no authentication required. */
export class ListPlansUseCase {
  constructor(private readonly plans: PlanRepository) {}

  async execute(input: ListPlansInput, ctx: ActorContext): AsyncResult<PlanDto[]> {
    const parsed = parseInput(ListPlansInputSchema, input);
    if (!parsed.ok) return parsed;
    const all = parsed.value.includeHidden && ctx.isPlatformAdmin;
    const plans = all ? await this.plans.listAll() : await this.plans.listPublic();
    if (!plans.ok) return plans;
    return ok(plans.value.map(toPlanDto));
  }
}
