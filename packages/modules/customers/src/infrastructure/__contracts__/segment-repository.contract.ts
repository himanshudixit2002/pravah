import { Money, unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { Segment } from '../../domain/segment';
import { validateSegmentConditions } from '../../domain/segment-dsl';
import {
  ORG_A,
  ORG_B,
  USER_1,
  insertCustomer,
  present,
  type CustomersAdapterBundle,
} from './bundle';

function aSegment(
  b: CustomersAdapterBundle,
  name: string,
  conditions: unknown,
  isSystem = false,
): Segment {
  return unwrapOrThrow(
    Segment.create({
      id: b.ids.next(),
      organizationId: ORG_A,
      name,
      conditions,
      isSystem,
      actorId: USER_1,
      now: b.clock.now(),
    }),
  );
}

/** Segments are unique per organization, versioned, and evaluated live against stats, tags and city. */
export const segmentRepositoryContract: ContractSuite<CustomersAdapterBundle> = (factory) => {
  it('inserts, lists live segments and refuses duplicate names', async () => {
    const b = await factory();
    b.actAs(USER_1);
    const vip = aSegment(b, 'VIP customers', {
      all: [{ fact: 'tags', op: 'contains', value: 'vip' }],
    });
    unwrapOrThrow(await b.segments.insert(vip));
    b.clock.advance(1000);
    const big = aSegment(b, 'Big spenders', {
      all: [{ fact: 'lifetime_spend', op: '>=', value: 100000 }],
    });
    unwrapOrThrow(await b.segments.insert(big));
    const dup = await b.segments.insert(aSegment(b, 'vip CUSTOMERS', { all: [] }));
    expect(!dup.ok && dup.error.code).toBe('SEGMENT_DUPLICATE');
    expect(unwrapOrThrow(await b.segments.listForOrganization(ORG_A)).map((s) => s.key)).toEqual([
      'vip-customers',
      'big-spenders',
    ]);
    expect(unwrapOrThrow(await b.segments.listForOrganization(ORG_B))).toEqual([]);
    expect(unwrapOrThrow(await b.segments.findById(ORG_A, vip.id))?.snapshot()).toEqual(
      vip.snapshot(),
    );
    expect(unwrapOrThrow(await b.segments.findById(ORG_B, vip.id))).toBeNull();
  });

  it('saves with version checks and hides deleted segments', async () => {
    const b = await factory();
    const vip = aSegment(b, 'VIP', { all: [{ fact: 'tags', op: 'contains', value: 'vip' }] });
    unwrapOrThrow(await b.segments.insert(vip));
    const stale = unwrapOrThrow(await b.segments.findById(ORG_A, vip.id));
    expect(vip.update({ name: 'VIP people' }, b.clock.now()).ok).toBe(true);
    const saved = unwrapOrThrow(await b.segments.save(vip));
    expect(saved.version).toBe(2);
    expect(saved.snapshot().name).toBe('VIP people');
    expect(saved.key).toBe('vip');
    expect(stale?.update({ name: 'Late' }, b.clock.now()).ok).toBe(true);
    const conflict = await b.segments.save(present(stale, 'stale segment'));
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    expect(saved.markDeleted(b.clock.now()).ok).toBe(true);
    unwrapOrThrow(await b.segments.save(saved));
    expect(unwrapOrThrow(await b.segments.listForOrganization(ORG_A))).toEqual([]);
    const members = await b.segments.membersOf(ORG_A, vip.id);
    expect(!members.ok && members.error.code).toBe('SEGMENT_NOT_FOUND');
    const ghost = Segment.rehydrate({ ...vip.snapshot(), id: b.ids.next<'SegmentId'>() });
    const missing = await b.segments.save(ghost);
    expect(!missing.ok && missing.error.code).toBe('SEGMENT_NOT_FOUND');
  });

  it('previews and lists members against live facts', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', {
      phone: '9876543210',
      tags: ['vip'],
      isB2b: true,
    });
    b.clock.advance(1000);
    const meera = await insertCustomer(b, ORG_A, 'Meera', { phone: '9876543211', tags: ['new'] });
    b.clock.advance(1000);
    await insertCustomer(b, ORG_A, 'Walk-in');
    await insertCustomer(b, ORG_B, 'Ravi B', { phone: '9876543210', tags: ['vip'] });
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: meera.id,
        invoiceId: b.ids.next(),
        grandTotal: Money.of(250_000, 'INR'),
        issuedAt: b.clock.now(),
      }),
    );
    const spenders = unwrapOrThrow(
      validateSegmentConditions({ all: [{ fact: 'lifetime_spend', op: '>=', value: 100000 }] }),
    );
    const preview = unwrapOrThrow(await b.segments.preview(ORG_A, spenders, 5));
    expect(preview.count).toBe(1);
    expect(preview.sample.map((c) => c.id)).toEqual([meera.id]);
    const everyone = unwrapOrThrow(validateSegmentConditions({ all: [] }));
    const all = unwrapOrThrow(await b.segments.preview(ORG_A, everyone, 2));
    expect(all.count).toBe(3);
    expect(all.sample).toHaveLength(2);
    const vipOrB2b = aSegment(b, 'VIP or B2B', {
      any: [
        { fact: 'tags', op: 'contains', value: 'VIP' },
        { fact: 'is_b2b', op: '=', value: true },
      ],
    });
    unwrapOrThrow(await b.segments.insert(vipOrB2b));
    expect(unwrapOrThrow(await b.segments.membersOf(ORG_A, vipOrB2b.id))).toEqual([ravi.id]);
    const recent = aSegment(b, 'Bought this month', {
      all: [{ fact: 'last_purchase_days_ago', op: '<=', value: 30 }],
    });
    unwrapOrThrow(await b.segments.insert(recent));
    expect(unwrapOrThrow(await b.segments.membersOf(ORG_A, recent.id))).toEqual([meera.id]);
    b.clock.advanceDays(40);
    expect(unwrapOrThrow(await b.segments.membersOf(ORG_A, recent.id))).toEqual([]);
    expect(!(await b.segments.membersOf(ORG_B, recent.id)).ok).toBe(true);
  });
};
