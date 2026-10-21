import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { auditTrailContract } from './__contracts__/audit-trail.contract';
import { impersonationSessionsContract } from './__contracts__/impersonation-sessions.contract';
import { InMemoryAuditTrail } from './in-memory-audit-trail';
import { InMemoryImpersonationSessions } from './in-memory-impersonation-sessions';

describeContract(
  'AuditTrail',
  () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const trail = new InMemoryAuditTrail({ clock, ids: new SequentialIdGenerator() });
    return { trail, query: trail, retention: trail, clock };
  },
  auditTrailContract,
  'in-memory',
);

describeContract(
  'ImpersonationSessions',
  () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const ids = new SequentialIdGenerator();
    const trail = new InMemoryAuditTrail({ clock, ids });
    const sessions = new InMemoryImpersonationSessions({ clock, ids, trail });
    return { sessions, query: trail, clock, signInAsAdmin: () => undefined };
  },
  impersonationSessionsContract,
  'in-memory',
);
