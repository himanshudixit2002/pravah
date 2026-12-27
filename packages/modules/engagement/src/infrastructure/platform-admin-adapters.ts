import { ok, type AsyncResult } from '@pravah/kernel';
import {
  type BlocklistLookup as AdminBlocklistLookup,
  type RiskSignalSink as AdminRiskSignalSink,
} from '@pravah/platform-admin';
import {
  type BlocklistLookup,
  type EngagementRiskSignal,
  type RiskSignalSink,
} from '../domain/ports';

/**
 * Engagement's risk port on top of platform-admin's `RiskSignalSink` (idempotent per source and dedupe
 * key; its Supabase version takes the service-role client).
 */
export class PlatformAdminRiskSignalSink implements RiskSignalSink {
  constructor(private readonly sink: AdminRiskSignalSink) {}

  async record(signal: EngagementRiskSignal): AsyncResult<void> {
    const recorded = await this.sink.record({
      organizationId: signal.organizationId,
      kind: signal.kind,
      subjectType: signal.subjectType,
      subjectId: signal.subjectId,
      customerId: signal.customerId,
      score: signal.score,
      details: signal.details,
      source: 'engagement',
      dedupeKey: signal.dedupeKey,
    });
    return recorded.ok ? ok() : recorded;
  }
}

/** Engagement's blocklist question on top of platform-admin's `BlocklistLookup.match`. */
export class PlatformAdminBlocklistLookup implements BlocklistLookup {
  constructor(private readonly lookup: AdminBlocklistLookup) {}

  async isBlocked(kind: 'phone' | 'email' | 'device', value: string): AsyncResult<boolean> {
    const matches = await this.lookup.match([{ kind, value }]);
    return matches.ok ? ok(matches.value.length > 0) : matches;
  }
}
