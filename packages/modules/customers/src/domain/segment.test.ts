import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { Segment } from './segment';

const NOW = new Date('2026-04-01T00:00:00.000Z');
const base = {
  id: asId<'SegmentId'>('50000000-0000-4000-8000-000000000001'),
  organizationId: WELL_KNOWN.organizationA,
  name: '  Big   spenders ',
  conditions: { all: [{ fact: 'lifetime_spend', op: '>=', value: 100 }] },
  actorId: WELL_KNOWN.ownerA,
  now: NOW,
};

describe('Segment', () => {
  it('creates with a derived key', () => {
    const r = Segment.create(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.snapshot()).toMatchObject({
      name: 'Big spenders',
      key: 'big-spenders',
      isSystem: false,
      version: 1,
      deletedAt: null,
    });
    expect(r.value.conditions).toEqual(base.conditions);
    expect(Segment.create({ ...base, name: '' }).ok).toBe(false);
    expect(Segment.create({ ...base, name: 'x'.repeat(81) }).ok).toBe(false);
    const bad = Segment.create({ ...base, conditions: { fact: 'x' } });
    expect(!bad.ok && bad.error.code).toBe('SEGMENT_INVALID_CONDITIONS');
  });

  it('updates unless system, and soft deletes', () => {
    const s = Segment.create(base);
    if (!s.ok) throw new Error('setup');
    const later = new Date('2026-04-02T00:00:00.000Z');
    expect(s.value.update({ name: 'Whales', conditions: { any: [] } }, later).ok).toBe(true);
    expect(s.value.snapshot()).toMatchObject({
      name: 'Whales',
      key: 'big-spenders',
      conditions: { any: [] },
      updatedAt: later,
    });
    expect(s.value.update({ name: '' }, later).ok).toBe(false);
    expect(s.value.update({ conditions: 1 }, later).ok).toBe(false);
    expect(s.value.update({}, later).ok).toBe(true);
    expect(s.value.markDeleted(later).ok).toBe(true);
    const afterDelete = s.value.update({ name: 'x' }, later);
    expect(!afterDelete.ok && afterDelete.error.code).toBe('SEGMENT_NOT_FOUND');
    const system = Segment.create({ ...base, isSystem: true });
    if (!system.ok) throw new Error('setup');
    const r = system.value.update({ name: 'x' }, later);
    expect(!r.ok && r.error.code).toBe('SEGMENT_SYSTEM_READONLY');
    expect(system.value.markDeleted(later).ok).toBe(false);
    expect(Segment.rehydrate(system.value.snapshot()).key).toBe('big-spenders');
  });
});
