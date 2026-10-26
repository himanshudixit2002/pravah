import { type ReportingDeps } from '../deps';
import { type ReportDefinition } from '../report-registry';
import { operationsReports } from './operations-reports';
import { salesReports } from './sales-reports';

/** The reports reporting provides from its own read models; other modules register theirs. */
export function builtInReports(
  deps: Pick<ReportingDeps, 'dashboard' | 'calendar'>,
): readonly ReportDefinition[] {
  return [...salesReports(deps), ...operationsReports(deps)];
}
