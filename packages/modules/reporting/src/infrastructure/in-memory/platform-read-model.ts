import { ok, type AsyncResult } from '@pravah/kernel';
import { eachDay } from '../../domain/local-date';
import { type DayRange } from '../../domain/period';
import { countsTowardMrr, totalMrr } from '../../domain/platform';
import { type PlatformReadModel } from '../../domain/ports';
import { type PlatformAnalyticsResult } from '../../domain/read-models';
import { type InMemoryReportingDatabase } from './database';

/** Mirrors `reporting_platform_analytics`: one row per day, distinct active organizations. */
export class InMemoryPlatformReadModel implements PlatformReadModel {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  analytics(range: DayRange): AsyncResult<PlatformAnalyticsResult> {
    const active = new Set<string>();
    for (const entry of this.db.platformOrgDays) {
      const [day = '', organizationId = ''] = entry.split('|');
      if (day >= range.from && day <= range.to) active.add(organizationId);
    }
    const subscriptions = [...this.db.subscriptions.values()];
    return Promise.resolve(
      ok({
        range,
        days: eachDay(range.from, range.to).map((day) => this.db.platformRow(day)),
        activeOrganizations: active.size,
        currentMrr: totalMrr(subscriptions),
        payingSubscriptions: subscriptions.filter((s) => countsTowardMrr(s.status)).length,
      }),
    );
  }
}
