'use server';

import {
  DeleteReportFilterInputSchema,
  DeleteReportScheduleInputSchema,
  SaveReportFilterInputSchema,
  ScheduleReportInputSchema,
  SetReportScheduleActiveInputSchema,
  type ReportingModule,
} from '@pravah/reporting';
import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction, type ActionContext } from '@/server/action';
import { getReporting } from './reporting';

const OrgSlugSchema = z.string().min(1).max(60);
const scoped = <T extends z.ZodType>(input: T) => z.object({ orgSlug: OrgSlugSchema, input });

async function runReporting<T>(
  orgSlug: string,
  context: ActionContext,
  run: (reporting: ReportingModule, ctx: ActorContext) => AsyncResult<T>,
): AsyncResult<T> {
  const [actor, reporting] = await Promise.all([context.orgActor(orgSlug), getReporting()]);
  const result = await run(reporting, actor.ctx);
  if (result.ok) refresh();
  return result;
}

/** A named set of parameters for one report, visible to its owner only. */
export const saveReportFilter = defineAction(
  scoped(SaveReportFilterInputSchema),
  ({ orgSlug, input }, context) =>
    runReporting(orgSlug, context, (reporting, ctx) =>
      reporting.useCases.saveReportFilter.execute(input, ctx),
    ),
  { name: 'reports.saveReportFilter' },
);

export const deleteReportFilter = defineAction(
  scoped(DeleteReportFilterInputSchema),
  ({ orgSlug, input }, context) =>
    runReporting(orgSlug, context, (reporting, ctx) =>
      reporting.useCases.deleteReportFilter.execute(input, ctx),
    ),
  { name: 'reports.deleteReportFilter' },
);

/** Emails the report on a schedule (`report.export`); the worker runs and delivers it. */
export const scheduleReport = defineAction(
  scoped(ScheduleReportInputSchema),
  ({ orgSlug, input }, context) =>
    runReporting(orgSlug, context, (reporting, ctx) =>
      reporting.useCases.scheduleReport.execute(input, ctx),
    ),
  { name: 'reports.scheduleReport' },
);

export const setReportScheduleActive = defineAction(
  scoped(SetReportScheduleActiveInputSchema),
  ({ orgSlug, input }, context) =>
    runReporting(orgSlug, context, (reporting, ctx) =>
      reporting.useCases.setReportScheduleActive.execute(input, ctx),
    ),
  { name: 'reports.setReportScheduleActive' },
);

export const deleteReportSchedule = defineAction(
  scoped(DeleteReportScheduleInputSchema),
  ({ orgSlug, input }, context) =>
    runReporting(orgSlug, context, (reporting, ctx) =>
      reporting.useCases.deleteReportSchedule.execute(input, ctx),
    ),
  { name: 'reports.deleteReportSchedule' },
);
