import { createActorContext, noopLogger } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME,
  SENSITIVE_EVENT_NAMES,
  createInMemoryAudit,
  parseCsv,
  redactSensitive,
  toAuditEntryDto,
} from './index';

describe('audit module', () => {
  it('exposes its name and a working in-memory module end to end', async () => {
    expect(MODULE_NAME).toBe('audit');
    expect(SENSITIVE_EVENT_NAMES).toHaveLength(10);
    const audit = createInMemoryAudit();
    const owner = createActorContext({
      clock: audit.clock,
      logger: noopLogger,
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      permissions: '*',
    });
    const recorded = await audit.recordAuditEntry.execute(
      {
        action: 'customer.merged',
        subjectType: 'customer',
        subjectId: 'c1',
        before: { email: 'a@example.com' },
        after: { email: 'b@example.com' },
      },
      owner,
    );
    expect(recorded.ok && toAuditEntryDto(recorded.value).diff).toEqual({
      email: { before: 'a***@example.com', after: 'b***@example.com' },
    });
    const listed = await audit.listAuditEntries.execute({}, owner);
    expect(listed.ok && listed.value.items.length).toBe(1);
    const csv = await audit.exportAuditCsv.execute({}, owner);
    expect(csv.ok && parseCsv(csv.value.csv).length).toBe(2);
    expect(redactSensitive({ otp: '123456' })).toEqual({ otp: '[REDACTED]' });
  });
});
