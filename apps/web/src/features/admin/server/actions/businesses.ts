'use server';

import { ok, type AsyncResult } from '@pravah/kernel';
import {
  OverridePlanInputSchema,
  ReactivateBusinessInputSchema,
  SuspendBusinessInputSchema,
  type BusinessPlanDto,
  type BusinessSummaryDto,
} from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, refreshTags } from '@/server/cache-tags';
import { adminActionScope } from '../action-scope';

/** Suspended or reactivated, the storefront and everything cached for the business changes. */
function refreshBusiness(business: BusinessSummaryDto): void {
  refreshTags(cacheTags.org(business.id), cacheTags.storefront(business.slug));
  refresh();
}

export const suspendBusiness = defineAction(
  SuspendBusinessInputSchema,
  async (input, context): AsyncResult<BusinessSummaryDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.suspendBusiness.execute(input, ctx);
    if (result.ok) refreshBusiness(result.value);
    return result;
  },
  { name: 'admin.suspendBusiness' },
);

export const reactivateBusiness = defineAction(
  ReactivateBusinessInputSchema,
  async (input, context): AsyncResult<BusinessSummaryDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.reactivateBusiness.execute(input, ctx);
    if (result.ok) refreshBusiness(result.value);
    return result;
  },
  { name: 'admin.reactivateBusiness' },
);

export const overrideBusinessPlan = defineAction(
  OverridePlanInputSchema,
  async (input, context): AsyncResult<BusinessPlanDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.overridePlan.execute(input, ctx);
    if (result.ok) {
      refreshTags(cacheTags.org(input.organizationId));
      refresh();
    }
    return result;
  },
  { name: 'admin.overrideBusinessPlan' },
);

/** One business in a picker: who it is and who owns it. */
export interface BusinessOption {
  readonly id: string;
  readonly displayName: string;
  readonly slug: string;
  readonly status: BusinessSummaryDto['status'];
  readonly ownerUserId: string;
  readonly ownerName: string | null;
  readonly ownerEmail: string | null;
}

const PICKER_LIMIT = 10;

/** The "view as" form's business search (name, page address, GSTIN or id). */
export const searchBusinessOptions = defineAction(
  z.object({ query: z.string().trim().max(120) }),
  async ({ query }, context): AsyncResult<readonly BusinessOption[]> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const page = await platformAdmin.queries.searchBusinesses.execute(
      { ...(query ? { query } : {}), limit: PICKER_LIMIT },
      ctx,
    );
    if (!page.ok) return page;
    return ok(
      page.value.items.map((business) => ({
        id: business.id,
        displayName: business.displayName,
        slug: business.slug,
        status: business.status,
        ownerUserId: business.ownerUserId,
        ownerName: business.ownerName,
        ownerEmail: business.ownerEmail,
      })),
    );
  },
  { name: 'admin.searchBusinessOptions' },
);
