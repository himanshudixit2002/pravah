import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type EntitlementService,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { BillingErrors } from '../domain/errors';
import { type Plan } from '../domain/plan';
import {
  type BillingInvoiceRepository,
  type EntitlementCache,
  type PlanLimitReporter,
  type PlanRepository,
  type SubscriptionRepository,
  type UsageCounterSource,
} from '../domain/ports';
import { type Subscription } from '../domain/subscription';
import { canManageBilling } from './authorization';

/** Everything the use cases need; the composition root supplies in-memory or Supabase adapters. */
export interface BillingDeps {
  readonly plans: PlanRepository;
  readonly subscriptions: SubscriptionRepository;
  readonly invoices: BillingInvoiceRepository;
  readonly usage: UsageCounterSource;
  readonly entitlements: EntitlementService;
  readonly entitlementCache: EntitlementCache;
  readonly limitReporter: PlanLimitReporter;
}

/** Validates an input with its contract schema; failures are `VALIDATION_FAILED` with the issues listed. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}

export async function loadSubscription(
  repository: SubscriptionRepository,
  organizationId: OrganizationId,
): AsyncResult<Subscription> {
  const found = await repository.findByOrganization(organizationId);
  if (!found.ok) return found;
  return found.value === null
    ? err(BillingErrors.SubscriptionNotFound({ organizationId }))
    : ok(found.value);
}

export async function loadPlan(repository: PlanRepository, code: string): AsyncResult<Plan> {
  const found = await repository.findByCode(code);
  if (!found.ok) return found;
  return found.value === null
    ? err(BillingErrors.PlanNotFound({ planCode: code }))
    : ok(found.value);
}

/** A plan a member may pick: public ones, or any plan for platform admins and the service role. */
export async function loadSelectablePlan(
  repository: PlanRepository,
  code: string,
  ctx: ActorContext,
): AsyncResult<Plan> {
  const plan = await loadPlan(repository, code);
  if (!plan.ok) return plan;
  if (
    !plan.value.isPublic &&
    !(ctx.isPlatformAdmin || (canManageBilling(ctx) && ctx.actorId === null))
  ) {
    return err(BillingErrors.PlanNotPublic({ planCode: code }));
  }
  return ok(plan.value);
}
