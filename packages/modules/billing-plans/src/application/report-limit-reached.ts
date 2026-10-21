import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ReportLimitReachedInputSchema, type ReportLimitReachedInput } from '../contracts/inputs';
import { type PlanLimitReporter } from '../domain/ports';
import { requireMember } from './authorization';
import { parseInput } from './deps';

/**
 * Other modules call this right after `ensureRemaining` returned `LIMIT_EXCEEDED`, so the platform can
 * notify the owner and the UI can show the upgrade prompt instead of a dead end.
 */
export class ReportLimitReachedUseCase {
  constructor(private readonly reporter: PlanLimitReporter) {}

  async execute(input: ReportLimitReachedInput, ctx: ActorContext): AsyncResult<void> {
    const parsed = parseInput(ReportLimitReachedInputSchema, input);
    if (!parsed.ok) return parsed;
    const org = requireMember(ctx);
    if (!org.ok) return org;
    return this.reporter.report({
      organizationId: org.value,
      limitKey: parsed.value.limitKey,
      limit: parsed.value.limit,
      used: parsed.value.used,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
  }
}
