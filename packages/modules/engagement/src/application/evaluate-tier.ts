import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { publishFrom } from './events';
import { parseInput } from './validate';

const EvaluateTierInputSchema = z.object({ customerId: z.uuid() });

/**
 * Re-evaluates a customer's tier against the current program (`loyalty.manage`), for example after the
 * tier thresholds changed. Earning already re-evaluates inside the same unit of work. Emits
 * `LoyaltyTierChanged` when the tier moves.
 */
export class EvaluateTierUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'accounts' | 'publisher' | 'ids'>) {}

  async execute(
    input: { readonly customerId: string },
    ctx: ActorContext,
  ): AsyncResult<{ readonly tierKey: string | null; readonly changed: boolean }> {
    const orgId = memberOrganization(ctx, PERMISSIONS.loyaltyManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EvaluateTierInputSchema, input);
    if (!parsed.ok) return parsed;
    const before = await this.deps.accounts.find(orgId.value, asId(parsed.value.customerId));
    if (!before.ok) return before;
    const written = await this.deps.accounts.evaluateTier(
      orgId.value,
      asId(parsed.value.customerId),
      ctx.clock.now(),
    );
    if (!written.ok) return written;
    await publishFrom(this.deps, ctx, [written.value.account]);
    const tierKey = written.value.account?.tierKey ?? before.value?.tierKey ?? null;
    return ok({ tierKey, changed: tierKey !== (before.value?.tierKey ?? null) });
  }
}
