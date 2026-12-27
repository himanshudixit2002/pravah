'use server';

import { AdminUpdatePlanInputSchema, type PlanDto } from '@pravah/billing-plans';
import { type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { cacheTags, refreshTags } from '@/server/cache-tags';
import { adminActionScope } from '../action-scope';

/**
 * Creates or edits a plan (billing-plans' `AdminUpdatePlan`, platform admins only, with the
 * loaded version as the concurrency check). Plans are data: the public pricing page is refreshed
 * here and businesses' entitlements follow within the entitlement cache's minutes, no deploy.
 */
export const savePlan = defineAction(
  AdminUpdatePlanInputSchema,
  async (input, context): AsyncResult<PlanDto> => {
    const { container, ctx } = await adminActionScope(context);
    const result = await container.billing.adminUpdatePlan.execute(input, ctx);
    if (result.ok) {
      refreshTags(cacheTags.plans());
      refresh();
    }
    return result;
  },
  { name: 'admin.savePlan' },
);
