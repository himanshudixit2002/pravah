import 'server-only';
import { type ReportingModule } from '@pravah/reporting';
import { cache } from 'react';
import { getContainer } from '@/server/container';
import { financeReportDefinitions } from './finance-reports';

/**
 * The reporting module for this request (report center, saved filters, schedules), from the
 * composition root, with accounting's reports in its registry next to reporting's own. The
 * registry is the module's extension point (`module.registry.register(...)`); the container does
 * not pass these definitions yet (SHELL_REQUESTS.md, finance #3), so they are registered here,
 * once per request (`React.cache`, and the container's module is built per request too).
 */
export const getReporting = cache(async (): Promise<ReportingModule> => {
  const { reporting, accounting } = await getContainer();
  for (const definition of financeReportDefinitions(accounting)) {
    if (!reporting.registry.get(definition.id).ok) {
      const registered = reporting.registry.register(definition);
      if (!registered.ok) throw new Error(`report ${definition.id}: ${registered.error.code}`);
    }
  }
  return reporting;
});
