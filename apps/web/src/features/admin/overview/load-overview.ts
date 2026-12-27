import 'server-only';
import { DEFAULT_CALENDAR, todayIn, type PlatformAnalyticsDto } from '@pravah/reporting';
import { analyticsRange, rangeDates, type AnalyticsRange } from '../model/analytics';
import { getPlatformAnalyticsQuery } from '../server/platform-admin';
import { loadAdminScope, valueOrFail } from '../server/scope';

export interface OverviewData {
  readonly range: AnalyticsRange;
  readonly analytics: PlatformAnalyticsDto;
}

/** Platform analytics for the period in the URL, ending today in the reporting calendar. */
export async function loadOverview(rawRange: string | undefined): Promise<OverviewData> {
  const [scope, query] = await Promise.all([loadAdminScope(), getPlatformAnalyticsQuery()]);
  const range = analyticsRange(rawRange);
  const dates = rangeDates(range, todayIn(DEFAULT_CALENDAR, scope.container.platform.clock));
  const analytics = valueOrFail(await query.execute(dates, scope.ctx));
  return { range, analytics };
}
