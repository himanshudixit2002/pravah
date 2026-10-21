import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type SubscriptionId } from '../../domain/billing-invoice';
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
import { type BillingDb } from './client';
import {
  ChangePlanResultSchema,
  RenewResultSchema,
  SubscriptionResultSchema,
  SubscriptionRowSchema,
  invoiceFromRow,
  prorationFromJson,
  subscriptionFromRow,
} from './rows';
import { callRpc, fromResponse } from './rpc';

type WriteJson = z.output<typeof SubscriptionResultSchema>;

function toWriteResult(json: WriteJson): SubscriptionWriteResult {
  return {
    subscription: Subscription.rehydrate(subscriptionFromRow(json.subscription)),
    invoice: json.invoice === null ? null : invoiceFromRow(json.invoice),
    changed: json.changed,
  };
}

/**
 * Every command is one `security definer` function that re-applies the domain rules. The per-organization
 * read goes through `billing_subscription` (security definer, any member) rather than the table: RLS on
 * `subscriptions` admits only `billing.manage` holders, but dashboard meters, upgrade prompts and the
 * billing page are for every member, and with the request-scoped client a plain select would answer
 * `null` for them and silently fall back to the free plan. `findById` and `listDue` are operator paths.
 */
export class SupabaseSubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly db: BillingDb) {}

  async findByOrganization(organizationId: OrganizationId): AsyncResult<Subscription | null> {
    const row = await callRpc(
      this.db,
      'billing_subscription',
      { p_org: organizationId },
      SubscriptionRowSchema.nullable(),
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Subscription.rehydrate(subscriptionFromRow(row.value)));
  }

  async findById(id: SubscriptionId): AsyncResult<Subscription | null> {
    const response = await this.db.from('subscriptions').select('*').eq('id', id).maybeSingle();
    const row = fromResponse(response, SubscriptionRowSchema.nullable(), 'subscriptions');
    if (!row.ok) return row;
    return ok(row.value === null ? null : Subscription.rehydrate(subscriptionFromRow(row.value)));
  }

  async listDue(now: Date, limit: number): AsyncResult<readonly Subscription[]> {
    const rows = await callRpc(
      this.db,
      'billing_due_subscriptions',
      { p_now: now.toISOString(), p_limit: limit },
      z.array(SubscriptionRowSchema),
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((row) => Subscription.rehydrate(subscriptionFromRow(row))));
  }

  async start(command: StartSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const json = await callRpc(
      this.db,
      'billing_start_subscription',
      {
        p_org: command.organizationId,
        p_plan: command.planCode,
        p_cycle: command.billingCycle,
        p_trial_plan: command.trialPlanCode,
        p_correlation: command.correlationId,
      },
      SubscriptionResultSchema,
    );
    return json.ok ? ok(toWriteResult(json.value)) : json;
  }

  async changePlan(command: ChangePlanCommand): AsyncResult<ChangePlanResult> {
    const json = await callRpc(
      this.db,
      'billing_change_plan',
      {
        p_org: command.organizationId,
        p_plan: command.planCode,
        p_immediate: command.immediate,
        p_expected_version: command.expectedVersion,
        p_correlation: command.correlationId,
      },
      ChangePlanResultSchema,
    );
    if (!json.ok) return json;
    return ok({
      ...toWriteResult(json.value),
      kind: json.value.kind,
      proration: json.value.proration === null ? null : prorationFromJson(json.value.proration),
    });
  }

  async cancel(command: CancelSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const json = await callRpc(
      this.db,
      'billing_cancel_subscription',
      {
        p_org: command.organizationId,
        p_expected_version: command.expectedVersion,
        p_correlation: command.correlationId,
      },
      SubscriptionResultSchema,
    );
    return json.ok ? ok(toWriteResult(json.value)) : json;
  }

  async renew(command: RenewSubscriptionCommand): AsyncResult<RenewSubscriptionResult> {
    const json = await callRpc(
      this.db,
      'billing_renew_subscription',
      { p_subscription: command.subscriptionId, p_correlation: command.correlationId },
      RenewResultSchema,
    );
    if (!json.ok) return json;
    return ok({ ...toWriteResult(json.value), kind: json.value.kind });
  }

  async markPastDue(command: MarkPastDueCommand): AsyncResult<SubscriptionWriteResult> {
    const json = await callRpc(
      this.db,
      'billing_mark_past_due',
      {
        p_org: command.organizationId,
        p_grace_days: command.graceDays,
        p_correlation: command.correlationId,
      },
      SubscriptionResultSchema,
    );
    return json.ok ? ok(toWriteResult(json.value)) : json;
  }

  async recover(command: RecoverSubscriptionCommand): AsyncResult<SubscriptionWriteResult> {
    const json = await callRpc(
      this.db,
      'billing_recover_subscription',
      { p_org: command.organizationId, p_correlation: command.correlationId },
      SubscriptionResultSchema,
    );
    return json.ok ? ok(toWriteResult(json.value)) : json;
  }

  async adminOverride(command: AdminOverrideCommand): AsyncResult<SubscriptionWriteResult> {
    const json = await callRpc(
      this.db,
      'billing_admin_override_subscription',
      {
        p_org: command.organizationId,
        p_plan: command.planCode,
        p_reason: command.reason,
        p_cycle: command.billingCycle,
        p_correlation: command.correlationId,
      },
      SubscriptionResultSchema,
    );
    return json.ok ? ok(toWriteResult(json.value)) : json;
  }
}
