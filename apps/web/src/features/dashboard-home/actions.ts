'use server';

import { type AsyncResult } from '@pravah/kernel';
import { SaveWidgetLayoutInputSchema, type WidgetLayoutDto } from '@pravah/reporting';
import { z } from 'zod';
import { OrgSlugSchema } from '@/features/company/shared/org-slug';
import { defineAction } from '@/server/action';

/**
 * The member's own dashboard arrangement (reporting validates bounds, sizes and overlaps and checks
 * the version, so two tabs cannot silently overwrite each other).
 */
export const saveWidgetLayout = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: SaveWidgetLayoutInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<WidgetLayoutDto> => {
    const [actor, { reporting }] = await Promise.all([orgActor(orgSlug), container()]);
    return reporting.useCases.saveWidgetLayout.execute(input, actor.ctx);
  },
  { name: 'home.saveWidgetLayout' },
);

/** Back to the default arrangement. */
export const resetWidgetLayout = defineAction(
  z.object({ orgSlug: OrgSlugSchema }),
  async ({ orgSlug }, { orgActor, container }): AsyncResult<WidgetLayoutDto> => {
    const [actor, { reporting }] = await Promise.all([orgActor(orgSlug), container()]);
    return reporting.useCases.resetWidgetLayout.execute(actor.ctx);
  },
  { name: 'home.resetWidgetLayout' },
);
