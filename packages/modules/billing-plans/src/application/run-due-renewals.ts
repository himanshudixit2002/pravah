import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RunDueRenewalsInputSchema, type RunDueRenewalsInput } from '../contracts/inputs';
import { type SubscriptionRepository } from '../domain/ports';
import { type RenewalKind } from '../domain/subscription-renewal';
import { requireOperator } from './authorization';
import { parseInput } from './deps';
import { RenewSubscriptionUseCase } from './renew-subscription';

export interface RunDueRenewalsReport {
  readonly processed: number;
  readonly outcomes: Readonly<Record<RenewalKind, number>>;
  readonly failures: readonly { readonly subscriptionId: string; readonly code: string }[];
}

/** The scheduled job: renews every due subscription once per run, isolating failures per row. */
export class RunDueRenewalsUseCase {
  private readonly renew: RenewSubscriptionUseCase;

  constructor(private readonly subscriptions: SubscriptionRepository) {
    this.renew = new RenewSubscriptionUseCase(subscriptions);
  }

  async execute(input: RunDueRenewalsInput, ctx: ActorContext): AsyncResult<RunDueRenewalsReport> {
    const parsed = parseInput(RunDueRenewalsInputSchema, input);
    if (!parsed.ok) return parsed;
    const allowed = requireOperator(ctx);
    if (!allowed.ok) return allowed;
    const due = await this.subscriptions.listDue(ctx.clock.now(), parsed.value.limit);
    if (!due.ok) return due;
    const outcomes: Record<RenewalKind, number> = {
      none: 0,
      renewed: 0,
      trial_ended: 0,
      downgraded: 0,
      cancelled: 0,
      expired: 0,
    };
    const failures: { subscriptionId: string; code: string }[] = [];
    for (const subscription of due.value) {
      const result = await this.renew.execute({ subscriptionId: subscription.id }, ctx);
      if (result.ok) {
        outcomes[result.value.kind] += 1;
      } else {
        failures.push({ subscriptionId: subscription.id, code: result.error.code });
        ctx.logger.warn('renewal failed', {
          subscriptionId: subscription.id,
          code: result.error.code,
          message: result.error.message,
        });
      }
    }
    return ok({ processed: due.value.length, outcomes, failures });
  }
}
