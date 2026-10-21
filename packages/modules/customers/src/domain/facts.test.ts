import { asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from './customer';
import { buildCustomerFacts, segmentFactsOf } from './facts';
import { Segment, slugifySegmentKey } from './segment';

const NOW = new Date('2026-04-10T00:00:00.000Z');
const customer: CustomerProps = {
  id: WELL_KNOWN.customer1,
  organizationId: WELL_KNOWN.organizationA,
  displayName: 'Ravi',
  phone: null,
  email: null,
  gstin: null,
  isB2b: true,
  birthday: '1990-05-01',
  tags: ['vip'],
  notes: null,
  consent: { marketing: false, whatsapp: false },
  userId: WELL_KNOWN.ownerB,
  linkedAt: null,
  mergedIntoId: null,
  source: 'manual',
  status: 'active',
  version: 1,
  createdAt: NOW,
  updatedAt: NOW,
  createdBy: null,
  deletedAt: null,
};

function segment(name: string, conditions: unknown, extra: { isSystem?: boolean } = {}): Segment {
  const r = Segment.create({
    id: asId(`50000000-0000-4000-8000-${name.length.toString(16).padStart(12, '0')}`),
    organizationId: WELL_KNOWN.organizationA,
    name,
    conditions,
    actorId: null,
    now: NOW,
    ...extra,
  });
  if (!r.ok) throw new Error(r.error.toString());
  return r.value;
}

describe('facts', () => {
  it('derives segment facts from stats and address city', () => {
    const f = segmentFactsOf(customer, null, 'Pune', NOW);
    expect(f).toEqual({
      lifetimeSpendMinor: 0n,
      visitCount: 0,
      lastPurchaseDaysAgo: null,
      firstPurchaseDaysAgo: null,
      tags: ['vip'],
      city: 'Pune',
      isB2b: true,
    });
    const withStats = segmentFactsOf(
      customer,
      {
        customerId: customer.id,
        organizationId: customer.organizationId,
        visitCount: 2,
        lifetimeSpend: money.paise(500),
        outstanding: money.zero(),
        firstPurchaseAt: new Date('2026-04-01T00:00:00.000Z'),
        lastPurchaseAt: new Date('2026-04-09T00:00:00.000Z'),
        updatedAt: NOW,
      },
      null,
      NOW,
    );
    expect(withStats).toMatchObject({
      lifetimeSpendMinor: 500n,
      visitCount: 2,
      lastPurchaseDaysAgo: 1,
      firstPurchaseDaysAgo: 9,
      city: null,
    });
  });

  it('lists matching live segments with ids and keys', () => {
    const vip = segment('VIP customers', { all: [{ fact: 'tags', op: 'contains', value: 'vip' }] });
    const spenders = segment('Big spenders', {
      all: [{ fact: 'lifetime_spend', op: '>', value: 1 }],
    });
    const deleted = segment('Gone', { all: [] });
    const gone = deleted.snapshot();
    const facts = buildCustomerFacts(
      customer,
      null,
      [vip.snapshot(), spenders.snapshot(), { ...gone, deletedAt: NOW }],
      null,
      NOW,
    );
    expect(facts.segmentIds).toEqual([vip.id]);
    expect(facts.segmentKeys).toEqual(['vip-customers']);
    expect(facts).toMatchObject({
      visitCount: 0,
      isB2b: true,
      birthday: '1990-05-01',
      linkedUserId: WELL_KNOWN.ownerB,
      tags: ['vip'],
    });
    expect(facts.lifetimeSpend.amount).toBe(0n);
  });

  it('slugifies keys', () => {
    expect(slugifySegmentKey('Spent over ₹10,000!')).toBe('spent-over-10-000');
    expect(slugifySegmentKey('   ')).toBe('segment');
    expect(slugifySegmentKey('x'.repeat(100))).toHaveLength(60);
  });
});
