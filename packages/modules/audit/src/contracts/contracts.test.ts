import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type AuditEntry } from '../domain/audit-entry';
import { type ImpersonationSession } from '../domain/impersonation';
import { AuditEntryDtoSchema, toAuditEntryDto } from './audit-entry';
import { AuditFilterInputSchema, PlatformAuditFilterInputSchema } from './audit-filter';
import { EXPORT_DEFAULT_MAX_ROWS, ExportAuditCsvInputSchema } from './export-audit-csv';
import {
  ImpersonationSessionDtoSchema,
  StartImpersonationSessionInputSchema,
  toImpersonationSessionDto,
} from './impersonation';
import { JsonValueSchema } from './json';
import { RecordAuditEntryInputSchema } from './record-audit-entry';
import { RetentionPolicyInputSchema } from './retention';

const entry: AuditEntry = {
  id: asId('00000000-0000-4000-8000-000000000001'),
  organizationId: WELL_KNOWN.organizationA,
  actorId: WELL_KNOWN.ownerA,
  actorType: 'user',
  action: 'invoice.voided',
  subjectType: 'invoice',
  subjectId: 'inv-1',
  before: { status: 'issued' },
  after: { status: 'void' },
  diff: { status: { before: 'issued', after: 'void' } },
  ip: '203.0.113.9',
  device: null,
  correlationId: 'c',
  eventId: null,
  occurredAt: new Date('2026-04-01T09:00:00.000Z'),
};

describe('AuditEntryDto', () => {
  it('maps and validates', () => {
    const dto = toAuditEntryDto(entry);
    expect(dto.occurredAt).toBe('2026-04-01T09:00:00.000Z');
    expect(AuditEntryDtoSchema.parse(dto)).toEqual(dto);
    expect(AuditEntryDtoSchema.safeParse({ ...dto, actorType: 'robot' }).success).toBe(false);
  });
});

describe('JsonValueSchema', () => {
  it('accepts nested JSON and rejects functions/undefined', () => {
    expect(JsonValueSchema.parse({ a: [1, 'x', null, { b: true }] })).toEqual({
      a: [1, 'x', null, { b: true }],
    });
    expect(JsonValueSchema.safeParse(() => 1).success).toBe(false);
    expect(JsonValueSchema.safeParse(undefined).success).toBe(false);
  });
});

describe('input schemas', () => {
  it('RecordAuditEntryInputSchema enforces the action grammar and trims subject ids', () => {
    const parsed = RecordAuditEntryInputSchema.parse({
      action: 'invoice.voided',
      subjectType: 'invoice',
      subjectId: ' 1 ',
    });
    expect(parsed.subjectId).toBe('1');
    expect(
      RecordAuditEntryInputSchema.safeParse({
        action: 'Invoice',
        subjectType: 'invoice',
        subjectId: '1',
      }).success,
    ).toBe(false);
    expect(
      RecordAuditEntryInputSchema.safeParse({
        action: 'invoice.voided',
        subjectType: 'in voice',
        subjectId: '1',
      }).success,
    ).toBe(false);
  });

  it('filters apply limits and defaults', () => {
    expect(AuditFilterInputSchema.parse({ limit: 100 }).limit).toBe(100);
    expect(AuditFilterInputSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(AuditFilterInputSchema.safeParse({ from: 'yesterday' }).success).toBe(false);
    expect(PlatformAuditFilterInputSchema.parse({}).scope).toBe('platform');
    expect(
      PlatformAuditFilterInputSchema.parse({
        scope: 'all',
        organizationId: WELL_KNOWN.organizationA,
      }).organizationId,
    ).toBe(WELL_KNOWN.organizationA);
    expect(ExportAuditCsvInputSchema.parse({}).maxRows).toBe(EXPORT_DEFAULT_MAX_ROWS);
    expect(ExportAuditCsvInputSchema.safeParse({ limit: 5 }).success).toBe(true);
    expect(ExportAuditCsvInputSchema.safeParse({ maxRows: 1_000_000 }).success).toBe(false);
    expect(RetentionPolicyInputSchema.safeParse({ defaultDays: 0 }).success).toBe(false);
  });

  it('impersonation schemas and dto', () => {
    expect(
      StartImpersonationSessionInputSchema.safeParse({
        organizationId: WELL_KNOWN.organizationA,
        targetUserId: WELL_KNOWN.ownerA,
        consentReference: '',
        reason: 'r',
      }).success,
    ).toBe(false);
    const session: ImpersonationSession = {
      id: asId('00000000-0000-4000-8000-000000000002'),
      adminUserId: WELL_KNOWN.ownerB,
      organizationId: WELL_KNOWN.organizationA,
      targetUserId: WELL_KNOWN.ownerA,
      consentReference: 'T',
      reason: 'R',
      status: 'active',
      startedAt: new Date('2026-04-01T09:00:00.000Z'),
      expiresAt: new Date('2026-04-01T10:00:00.000Z'),
      endedAt: null,
      endedBy: null,
      ip: null,
      device: null,
      version: 1,
    };
    const active = toImpersonationSessionDto(session, new Date('2026-04-01T09:30:00.000Z'));
    expect(active.state).toBe('active');
    expect(ImpersonationSessionDtoSchema.parse(active)).toEqual(active);
    const expired = toImpersonationSessionDto(session, new Date('2026-04-01T10:00:00.000Z'));
    expect(expired.state).toBe('expired');
    const ended = toImpersonationSessionDto(
      { ...session, status: 'ended', endedAt: session.expiresAt, endedBy: WELL_KNOWN.ownerB },
      new Date(),
    );
    expect(ended.state).toBe('ended');
    expect(ended.endedAt).toBe('2026-04-01T10:00:00.000Z');
  });
});
