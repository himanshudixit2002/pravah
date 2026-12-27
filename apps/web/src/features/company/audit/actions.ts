'use server';

import { ExportAuditCsvInputSchema, type ExportAuditCsvOutput } from '@pravah/audit';
import { type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { OrgSlugSchema } from '../shared/org-slug';

/**
 * The audit log as CSV for the current filters (`audit.view`). The audit module caps the rows,
 * neutralises spreadsheet formulas and records the export itself (`audit.exported`).
 */
export const exportAuditCsv = defineAction(
  z.object({ orgSlug: OrgSlugSchema, filter: ExportAuditCsvInputSchema }),
  async ({ orgSlug, filter }, { orgActor, container }): AsyncResult<ExportAuditCsvOutput> => {
    const [actor, { audit }] = await Promise.all([orgActor(orgSlug), container()]);
    return audit.exportAuditCsv.execute(filter, actor.ctx);
  },
  { name: 'audit.exportCsv' },
);
