'use server';

import { type AsyncResult } from '@pravah/kernel';
import { DecideModerationInputSchema, type ModerationDecisionDto } from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { cacheTags, refreshTags } from '@/server/cache-tags';
import { adminActionScope } from '../action-scope';

/**
 * Decides a report and every other open report about the same content. Content owned by a
 * business (listings, products, campaigns) shows on its public pages, so the business's cached
 * pages are refreshed.
 */
export const decideModeration = defineAction(
  DecideModerationInputSchema,
  async (input, context): AsyncResult<ModerationDecisionDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.decideModeration.execute(input, ctx);
    if (result.ok) {
      refreshTags(cacheTags.org(result.value.case.organizationId));
      refresh();
    }
    return result;
  },
  { name: 'admin.decideModeration' },
);
