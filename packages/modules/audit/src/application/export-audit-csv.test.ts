import {
  CommonErrors,
  FixedClock,
  SequentialIdGenerator,
  createActorContext,
  err,
  noopLogger,
  ok,
} from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type AuditEntryQuery, type AuditTrail } from '../domain/ports';
import { InMemoryAuditTrail } from '../infrastructure/in-memory-audit-trail';
import { ExportAuditCsvUseCase } from './export-audit-csv';

const clock = new FixedClock('2026-04-01T09:00:00.000Z');
const owner = createActorContext({
  clock,
  logger: noopLogger,
  organizationId: WELL_KNOWN.organizationA,
  actorId: WELL_KNOWN.ownerA,
  permissions: ['audit.view'],
});

describe('ExportAuditCsvUseCase adapter failures', () => {
  it('returns the query error untouched', async () => {
    const failingQuery: AuditEntryQuery = {
      list: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      findById: () => Promise.resolve(ok(null)),
    };
    const trail = new InMemoryAuditTrail({ clock, ids: new SequentialIdGenerator() });
    const useCase = new ExportAuditCsvUseCase(failingQuery, trail);
    const result = await useCase.execute({}, owner);
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
    expect(trail.entries).toEqual([]);
  });

  it('fails the export when the export itself cannot be recorded', async () => {
    const trail = new InMemoryAuditTrail({ clock, ids: new SequentialIdGenerator() });
    await trail.record(
      { action: 'product.updated', subjectType: 'product', subjectId: '1' },
      owner,
    );
    const failingTrail: AuditTrail = {
      record: () => Promise.resolve(err(CommonErrors.Forbidden({ reason: 'rls' }))),
    };
    const useCase = new ExportAuditCsvUseCase(trail, failingTrail);
    const result = await useCase.execute({}, owner);
    expect(!result.ok && result.error.code).toBe('FORBIDDEN');
  });
});
