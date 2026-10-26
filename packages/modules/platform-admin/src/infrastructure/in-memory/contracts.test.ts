import { describeContract } from '@pravah/testing';
import { describe } from 'vitest';
import {
  blocklistLookupContract,
  impersonationTokensContract,
  jobRunRepositoryContract,
  reportContentContract,
  riskSignalSinkContract,
} from '../__contracts__';
import { createPlatformAdminTestBed } from '../test-bed';

describe('in-memory adapters pass the port contracts', () => {
  describeContract(
    'BlocklistLookup',
    () => {
      const bed = createPlatformAdminTestBed();
      return {
        lookup: bed.module.ports.blocklistLookup,
        block: (kind, raw, expiresAt = null) => {
          bed.kit.block(kind, raw, expiresAt);
        },
        now: bed.clock.now(),
      };
    },
    blocklistLookupContract,
    'InMemoryBlocklistLookup',
  );

  describeContract(
    'RiskSignalSink',
    () => {
      const bed = createPlatformAdminTestBed();
      const shop = bed.kit.business({ slug: 'chai-point' });
      return { sink: bed.module.ports.riskSignalSink, organizationId: shop.id };
    },
    riskSignalSinkContract,
    'InMemoryRiskSignalSink',
  );

  describeContract(
    'ReportContent',
    () => {
      const bed = createPlatformAdminTestBed();
      const shop = bed.kit.business({ slug: 'chai-point' });
      const alice = bed.kit.user().id;
      const bob = bed.kit.user().id;
      return {
        reportContent: bed.module.ports.reportContent,
        organizationId: shop.id,
        reporters: [alice, bob] as const,
        ctx: (userId) =>
          userId === null ? bed.userCtx(alice, { actorId: null }) : bed.userCtx(userId),
      };
    },
    reportContentContract,
    'ReportContentUseCase (in-memory)',
  );

  describeContract(
    'ImpersonationTokens',
    () => {
      const bed = createPlatformAdminTestBed();
      const shop = bed.kit.business({ slug: 'chai-point' });
      const other = bed.kit.admin();
      return {
        tokens: bed.deps.impersonation,
        adminCtx: bed.adminCtx(),
        otherAdminCtx: bed.adminCtx({ actorId: other }),
        serviceCtx: bed.serviceCtx(),
        organizationId: shop.id,
        targetUserId: shop.ownerUserId,
        expire: () => bed.clock.advance(31 * 60_000),
      };
    },
    impersonationTokensContract,
    'InMemoryImpersonationTokens',
  );

  describeContract(
    'JobRunRepository',
    () => {
      const bed = createPlatformAdminTestBed();
      return { repository: bed.deps.jobs, advance: (ms) => bed.clock.advance(ms) };
    },
    jobRunRepositoryContract,
    'InMemoryJobRunRepository',
  );
});
