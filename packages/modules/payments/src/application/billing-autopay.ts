import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type AutopayDto } from '../contracts/dtos';
import {
  CancelBillingAutopayInputSchema,
  OrganizationInputSchema,
  StartBillingAutopayInputSchema,
} from '../contracts/inputs';
import { PaymentErrors } from '../domain/errors';
import { isAutopayLive, type GatewaySubscription } from '../domain/gateway-subscription';
import { PRAVAH_NOTES } from '../domain/notes';
import { requireBillingManager } from './access';
import { moneyFromInput, parseInput, type PaymentsDeps } from './deps';
import { toAutopayDto } from './dto';

/**
 * Platform billing autopay: a gateway subscription on the platform account charges the plan every
 * cycle. The customer authorizes the mandate on `shortUrl`; charges arrive as `subscription.charged`
 * webhooks (platform-billing `PaymentCaptured`, which billing-plans settles) and `pending`/`halted`
 * as `PaymentFailed` dunning signals.
 */
export class StartBillingAutopayUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<AutopayDto> {
    const input = parseInput(StartBillingAutopayInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const amount = moneyFromInput(input.value.amount);
    if (!amount.ok) return amount;
    const latest = await this.deps.subscriptions.findLatest(organizationId);
    if (!latest.ok) return latest;
    if (latest.value !== null && isAutopayLive(latest.value.status)) {
      return err(
        PaymentErrors.AutopayAlreadyActive({
          gatewaySubscriptionId: latest.value.gatewaySubscriptionId,
        }),
      );
    }
    const gateway = this.deps.gateways.platform();
    const created = await gateway.createSubscription({
      gatewayPlanId: input.value.gatewayPlanId,
      totalCount: input.value.totalCount,
      notes: {
        [PRAVAH_NOTES.organizationId]: organizationId,
        [PRAVAH_NOTES.billingSubscriptionId]: input.value.billingSubscriptionId,
      },
      startAt: null,
    });
    if (!created.ok) return created;
    const now = ctx.clock.now();
    const saved = await this.deps.subscriptions.save(
      {
        id: this.deps.ids.next<'GatewaySubscriptionId'>(),
        organizationId,
        billingSubscriptionId: asId(input.value.billingSubscriptionId),
        provider: gateway.provider,
        gatewaySubscriptionId: created.value.gatewaySubscriptionId,
        gatewayPlanId: created.value.gatewayPlanId,
        amount: amount.value,
        status: created.value.status,
        shortUrl: created.value.shortUrl,
        currentStart: created.value.currentStart,
        currentEnd: created.value.currentEnd,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
      },
      { actorId: ctx.actorId, correlationId: ctx.correlationId },
    );
    return saved.ok ? ok(toAutopayDto(saved.value)) : saved;
  }
}

export class CancelBillingAutopayUseCase {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<AutopayDto> {
    const input = parseInput(CancelBillingAutopayInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const latest = await this.deps.subscriptions.findLatest(organizationId);
    if (!latest.ok) return latest;
    if (latest.value === null || !isAutopayLive(latest.value.status)) {
      return err(PaymentErrors.AutopayNotFound({ organizationId }));
    }
    const cancelled = await this.deps.gateways
      .platform()
      .cancelSubscription(latest.value.gatewaySubscriptionId, input.value.atCycleEnd);
    if (!cancelled.ok) return cancelled;
    const now = ctx.clock.now();
    const next: GatewaySubscription = {
      ...latest.value,
      status: cancelled.value.status,
      cancelledAt: cancelled.value.status === 'cancelled' ? now : latest.value.cancelledAt,
      currentEnd: cancelled.value.currentEnd ?? latest.value.currentEnd,
      updatedAt: now,
    };
    const saved = await this.deps.subscriptions.save(next, {
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    return saved.ok ? ok(toAutopayDto(saved.value)) : saved;
  }
}

export class GetBillingAutopayQuery {
  constructor(private readonly deps: PaymentsDeps) {}

  async execute(raw: unknown, ctx: ActorContext): AsyncResult<AutopayDto | null> {
    const input = parseInput(OrganizationInputSchema, raw);
    if (!input.ok) return input;
    const organizationId = asId<'OrganizationId'>(input.value.organizationId);
    const allowed = requireBillingManager(ctx, organizationId);
    if (!allowed.ok) return allowed;
    const latest = await this.deps.subscriptions.findLatest(organizationId);
    if (!latest.ok) return latest;
    return ok(latest.value === null ? null : toAutopayDto(latest.value));
  }
}
