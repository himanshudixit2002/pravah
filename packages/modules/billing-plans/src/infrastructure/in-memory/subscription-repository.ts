import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type SubscriptionId } from '../../domain/billing-invoice';
import { BillingErrors } from '../../domain/errors';
import { type Plan } from '../../domain/plan';
import {
  type AdminOverrideCommand,
  type CancelSubscriptionCommand,
  type ChangePlanCommand,
  type ChangePlanResult,
  type MarkPastDueCommand,
  type RecoverSubscriptionCommand,
  type RenewSubscriptionCommand,
  type RenewSubscriptionResult,
  type StartSubscriptionCommand,
  type SubscriptionRepository,
  type SubscriptionWriteResult,
} from '../../domain/ports';
import { Subscription } from '../../domain/subscription';
import { isDue } from '../../domain/subscription-renewal';
import { type SubscriptionProps } from '../../domain/subscription-props';
import { isTerminalStatus } from '../../domain/subscription-status';
import { type InMemoryBillingStore } from './store';

function dueAt(props: SubscriptionProps): number {
  if (props.status === 'trialing') return props.trialEndsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  if (props.status === 'past_due') return props.graceUntil?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return props.currentPeriodEnd.getTime();
}

/** Applies the aggregate's rules and commits through the store, exactly as the SQL functions do. */
export class InMemorySubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly store: InMemoryBillingStore) {}

  findByOrganization(organizationId: OrganizationId): AsyncResult<Subscription | null> {
    const props = this.store.subscriptionOf(organizationId);
    return Promise.resolve(ok(props === null ? null : Subscription.rehydrate(props)));
  }

  findById(id: SubscriptionId): AsyncResult<Subscription | null> {
    const props = this.store.subscriptions.get(id);
    return Promise.resolve(ok(props === undefined ? null : Subscription.rehydrate(props)));
  }

  listDue(now: Date, limit: number): AsyncResult<readonly Subscription[]> {
    const due = [...this.store.subscriptions.values()]
      .filter((props) => isDue(props, now))
      .sort((a, b) => dueAt(a) - dueAt(b))
      .slice(0, limit)
      .map((props) => Subscription.rehydrate(props));
    return Promise.resolve(ok(due));
  }

  async start(command: StartSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const plan = this.plan(command.planCode);
    if (!plan.ok) return plan;
    let trialPlan: Plan | null = null;
    if (command.trialPlanCode !== null) {
      const found = this.plan(command.trialPlanCode);
      if (!found.ok) return found;
      trialPlan = found.value;
    }
    const now = this.store.clock.now();
    const existing = this.store.subscriptionOf(command.organizationId);
    const args = {
      plan: plan.value,
      trialPlan,
      billingCycle: command.billingCycle,
      now,
      actorId: command.actorId,
    };
    if (existing !== null) {
      const subscription = Subscription.rehydrate(existing);
      const terminal = isTerminalStatus(existing.status);
      const outcome = terminal ? subscription.resubscribe(args) : subscription.adoptTrial(args);
      if (!outcome.ok) return outcome;
      // A live start turned into a trial: the trial replaces the first period, so its invoice is void.
      if (!terminal) this.store.voidDueInvoices(existing.id);
      return this.store.commit(subscription, outcome.value.invoice, command, false);
    }
    const started = Subscription.start({
      ...args,
      id: this.store.ids.next<'SubscriptionId'>(),
      organizationId: command.organizationId,
    });
    if (!started.ok) return started;
    return this.store.commit(
      started.value.subscription,
      started.value.outcome.invoice,
      command,
      true,
    );
  }

  async changePlan(command: ChangePlanCommand): AsyncResult<ChangePlanResult> {
    const loaded = this.load(command.organizationId, command.expectedVersion);
    if (!loaded.ok) return loaded;
    const currentPlan = this.plan(loaded.value.planCode);
    if (!currentPlan.ok) return currentPlan;
    const newPlan = this.plan(command.planCode);
    if (!newPlan.ok) return newPlan;
    const outcome = loaded.value.changePlan({
      currentPlan: currentPlan.value,
      newPlan: newPlan.value,
      immediate: command.immediate,
      now: this.store.clock.now(),
      actorId: command.actorId,
    });
    if (!outcome.ok) return outcome;
    const committed = await this.store.commit(loaded.value, outcome.value.invoice, command, false);
    if (!committed.ok) return committed;
    return ok({ ...committed.value, kind: outcome.value.kind, proration: outcome.value.proration });
  }

  async cancel(command: CancelSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const loaded = this.load(command.organizationId, command.expectedVersion);
    if (!loaded.ok) return loaded;
    const outcome = loaded.value.requestCancellation(this.store.clock.now(), command.actorId);
    if (!outcome.ok) return outcome;
    return this.store.commit(loaded.value, null, command, false);
  }

  async renew(command: RenewSubscriptionCommand): AsyncResult<RenewSubscriptionResult> {
    const props = this.store.subscriptions.get(command.subscriptionId);
    if (props === undefined) {
      return err(BillingErrors.SubscriptionNotFound({ subscriptionId: command.subscriptionId }));
    }
    const subscription = Subscription.rehydrate(props);
    const outcome = subscription.renew({
      now: this.store.clock.now(),
      resolvePlan: (code) => this.store.plans.get(code) ?? null,
      actorId: command.actorId,
    });
    if (!outcome.ok) return outcome;
    const committed = await this.store.commit(subscription, outcome.value.invoice, command, false);
    if (!committed.ok) return committed;
    return ok({ ...committed.value, kind: outcome.value.kind });
  }

  async markPastDue(command: MarkPastDueCommand): AsyncResult<SubscriptionWriteResult> {
    const loaded = this.load(command.organizationId, null);
    if (!loaded.ok) return loaded;
    const outcome = loaded.value.markPastDue(
      this.store.clock.now(),
      command.graceDays,
      command.actorId,
    );
    if (!outcome.ok) return outcome;
    return this.store.commit(loaded.value, null, command, false);
  }

  async recover(command: RecoverSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const loaded = this.load(command.organizationId, null);
    if (!loaded.ok) return loaded;
    const outcome = loaded.value.recover(this.store.clock.now(), command.actorId);
    if (!outcome.ok) return outcome;
    return this.store.commit(loaded.value, null, command, false);
  }

  async adminOverride(command: AdminOverrideCommand): AsyncResult<SubscriptionWriteResult> {
    const loaded = this.load(command.organizationId, null);
    if (!loaded.ok) return loaded;
    const plan = this.plan(command.planCode);
    if (!plan.ok) return plan;
    const outcome = loaded.value.adminOverride({
      plan: plan.value,
      reason: command.reason,
      billingCycle: command.billingCycle,
      now: this.store.clock.now(),
      actorId: command.actorId,
    });
    if (!outcome.ok) return outcome;
    return this.store.commit(loaded.value, null, command, false);
  }

  private load(
    organizationId: OrganizationId,
    expectedVersion: number | null,
  ): Result<Subscription, DomainError> {
    const props = this.store.subscriptionOf(organizationId);
    if (props === null) return err(BillingErrors.SubscriptionNotFound({ organizationId }));
    if (expectedVersion !== null && props.version !== expectedVersion) {
      return err(CommonErrors.Conflict({ expected: expectedVersion, actual: props.version }));
    }
    return ok(Subscription.rehydrate(props));
  }

  private plan(code: string): Result<Plan, DomainError> {
    const plan = this.store.plans.get(code);
    return plan === undefined ? err(BillingErrors.PlanNotFound({ planCode: code })) : ok(plan);
  }
}
