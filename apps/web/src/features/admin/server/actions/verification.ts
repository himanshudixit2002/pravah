'use server';

import { type AsyncResult } from '@pravah/kernel';
import { DecideVerificationInputSchema, type VerificationRequestDto } from '@pravah/platform-admin';
import { refresh } from 'next/cache';
import { defineAction } from '@/server/action';
import { cacheTags, refreshTags } from '@/server/cache-tags';
import { adminActionScope } from '../action-scope';

/**
 * Approves (verified badge on the storefront at once: the storefront cache is refreshed) or
 * rejects a verification request with a reason the business sees.
 */
export const decideVerification = defineAction(
  DecideVerificationInputSchema,
  async (input, context): AsyncResult<VerificationRequestDto> => {
    const { platformAdmin, ctx } = await adminActionScope(context);
    const result = await platformAdmin.useCases.decideVerification.execute(input, ctx);
    if (result.ok) {
      refreshTags(
        cacheTags.org(result.value.organizationId),
        cacheTags.storefront(result.value.businessSlug),
      );
      refresh();
    }
    return result;
  },
  { name: 'admin.decideVerification' },
);
