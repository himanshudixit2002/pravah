'use server';

import { ExportGstr1InputSchema } from '@pravah/tax';
import { z } from 'zod';
import { defineAction } from '@/server/action';

/**
 * GSTR-1 of a month as the GSTN offline tool's JSON (`report.export` and a GST viewer). Nothing
 * is stored: the browser saves the file the action returns.
 */
export const exportGstr1Json = defineAction(
  z.object({ orgSlug: z.string().min(1).max(60), input: ExportGstr1InputSchema }),
  async ({ orgSlug, input }, { orgActor, container }) => {
    const [actor, { tax }] = await Promise.all([orgActor(orgSlug), container()]);
    return tax.useCases.exportGstr1Json.execute(input, actor.ctx);
  },
  { name: 'gst.exportGstr1Json' },
);
