'use server';

import {
  PlanCodeSchema,
  type PlanChangePreviewDto,
  type PlanChangeResultDto,
  type SubscriptionDto,
} from '@pravah/billing-plans';
import { type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { OrgSlugSchema } from '@/features/company/shared/org-slug';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';

/**
 * Billing page actions. Previews are open to any member (the billing-plans query runs the same
 * rules without writing); changes and cancellation need `billing.manage`, checked by the use cases
 * and by the `billing_*` SQL functions.
 */
export const previewPlanChange = defineAction(
  z.object({ orgSlug: OrgSlugSchema, planCode: PlanCodeSchema }),
  async ({ orgSlug, planCode }, { orgActor, container }): AsyncResult<PlanChangePreviewDto> => {
    const [actor, { billing }] = await Promise.all([orgActor(orgSlug), container()]);
    return billing.previewPlanChange.execute({ planCode, immediate: false }, actor.ctx);
  },
  { name: 'billing.preview' },
);

/** Upgrades apply now with the prorated invoice; downgrades are scheduled for the period end. */
export const changePlan = defineAction(
  z.object({
    orgSlug: OrgSlugSchema,
    planCode: PlanCodeSchema,
    expectedVersion: z.number().int().min(1),
  }),
  async (
    { orgSlug, planCode, expectedVersion },
    { orgActor, container },
  ): AsyncResult<PlanChangeResultDto> => {
    const [actor, { billing }] = await Promise.all([orgActor(orgSlug), container()]);
    const changed = await billing.changePlan.execute(
      { planCode, immediate: false, expectedVersion },
      actor.ctx,
    );
    if (changed.ok) {
      // The plan decides features and limits everywhere, including the public storefront.
      expireTags(cacheTags.org(actor.organization.id));
      refresh();
    }
    return changed;
  },
  { name: 'billing.changePlan' },
);

/** Cancels at the end of the paid period; the business falls back to the free plan then. */
export const cancelSubscription = defineAction(
  z.object({ orgSlug: OrgSlugSchema, expectedVersion: z.number().int().min(1) }),
  async ({ orgSlug, expectedVersion }, { orgActor, container }): AsyncResult<SubscriptionDto> => {
    const [actor, { billing }] = await Promise.all([orgActor(orgSlug), container()]);
    const cancelled = await billing.cancelSubscription.execute({ expectedVersion }, actor.ctx);
    if (cancelled.ok) refresh();
    return cancelled;
  },
  { name: 'billing.cancel' },
);
