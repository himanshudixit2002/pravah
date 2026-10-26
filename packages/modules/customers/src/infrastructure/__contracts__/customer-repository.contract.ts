import { Money, unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { Customer } from '../../domain/customer';
import { planMerge } from '../../domain/merge';
import { type ImportUpsertRow } from '../../domain/ports';
import { type NormalizedProfile } from '../../domain/profile';
import { createAddress } from '../../domain/address';
import {
  ORG_A,
  ORG_B,
  USER_1,
  USER_2,
  insertCustomer,
  linkViaOtp,
  present,
  type CustomersAdapterBundle,
} from './bundle';

function profile(overrides: Partial<NormalizedProfile> = {}): NormalizedProfile {
  return {
    displayName: 'Imported',
    phone: null,
    email: null,
    gstin: null,
    isB2b: false,
    birthday: null,
    tags: [],
    notes: null,
    consent: { marketing: false, whatsapp: false },
    ...overrides,
  };
}

/** Identity per organization, optimistic concurrency, search, import and merge as units of work. */
export const customerRepositoryContract: ContractSuite<CustomersAdapterBundle> = (factory) => {
  it('inserts, finds and refuses a second row with the same phone or email in the organization', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi Kumar', {
      phone: '9876543210',
      email: 'ravi@example.com',
    });
    expect(b.bus.ofName('CustomerCreated').map((e) => e.payload.customerId)).toEqual([ravi.id]);
    const byId = unwrapOrThrow(await b.customers.findById(ORG_A, ravi.id));
    expect(byId?.snapshot()).toEqual(ravi.snapshot());
    expect(unwrapOrThrow(await b.customers.findById(ORG_B, ravi.id))).toBeNull();
    const byPhone = unwrapOrThrow(
      await b.customers.findByContacts(ORG_A, [{ type: 'phone', value: '+919876543210' }]),
    );
    expect(byPhone.map((c) => c.id)).toEqual([ravi.id]);
    const byEmail = unwrapOrThrow(
      await b.customers.findByContacts(ORG_A, [{ type: 'email', value: 'ravi@example.com' }]),
    );
    expect(byEmail.map((c) => c.id)).toEqual([ravi.id]);
    expect(
      unwrapOrThrow(
        await b.customers.findByContacts(ORG_B, [{ type: 'phone', value: '+919876543210' }]),
      ),
    ).toEqual([]);

    const samePhone = Customer.create({
      id: b.ids.next(),
      organizationId: ORG_A,
      source: 'pos',
      actorId: USER_1,
      now: b.clock.now(),
      eventId: b.ids.next(),
      displayName: 'Other',
      phone: '+91 98765 43210',
    });
    const dup = await b.customers.insert(unwrapOrThrow(samePhone));
    expect(!dup.ok && dup.error.code).toBe('CUSTOMER_DUPLICATE');
    expect(!dup.ok && dup.error.details.existingCustomerId).toBe(ravi.id);
    // The same person is a different customer in another business.
    const inB = await insertCustomer(b, ORG_B, 'Ravi K', { phone: '9876543210' });
    expect(inB.snapshot().phone).toBe('+919876543210');
    const both = unwrapOrThrow(await b.customers.findByIds(ORG_A, [ravi.id, inB.id, ravi.id]));
    expect(both.map((c) => c.id)).toEqual([ravi.id]);
  });

  it('saves with optimistic concurrency and keeps contacts unique', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    await insertCustomer(b, ORG_A, 'Meera', { phone: '9876543211' });
    const stale = unwrapOrThrow(await b.customers.findById(ORG_A, ravi.id));
    expect(ravi.update({ displayName: 'Ravi Kumar', tags: ['vip'] }, b.clock.now()).ok).toBe(true);
    const saved = unwrapOrThrow(await b.customers.save(ravi));
    expect(saved.version).toBe(2);
    expect(saved.snapshot().displayName).toBe('Ravi Kumar');
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, ravi.id))?.snapshot().tags).toEqual([
      'vip',
    ]);
    expect(stale?.update({ notes: 'late' }, b.clock.now()).ok).toBe(true);
    const conflict = await b.customers.save(present(stale, 'stale customer'));
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    expect(saved.update({ phone: '9876543211' }, b.clock.now()).ok).toBe(true);
    const dup = await b.customers.save(saved);
    expect(!dup.ok && dup.error.code).toBe('CUSTOMER_DUPLICATE');
    const ghost = Customer.rehydrate({ ...ravi.snapshot(), id: b.ids.next<'CustomerId'>() });
    const missing = await b.customers.save(ghost);
    expect(!missing.ok && missing.error.code).toBe('CUSTOMER_NOT_FOUND');
  });

  it('lists newest first with keyset pages, search and filters', async () => {
    const b = await factory();
    const names = ['Anita Desai', 'Bharat Shah', 'Chitra Rao', 'Deepak Nair', 'Esha Pillai'];
    const created: Customer[] = [];
    for (const [i, name] of names.entries()) {
      b.clock.advance(1000);
      created.push(
        await insertCustomer(b, ORG_A, name, {
          phone: `98765432${10 + i}`,
          email: `${name.split(' ')[0]?.toLowerCase()}@example.com`,
          tags: i % 2 === 0 ? ['even'] : ['odd'],
          isB2b: i === 4,
        }),
      );
    }
    await insertCustomer(b, ORG_B, 'Anita B', { phone: '9876543210' });
    const page1 = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, page: { limit: 2 } }),
    );
    expect(page1.items.map((c) => c.snapshot().displayName)).toEqual([
      'Esha Pillai',
      'Deepak Nair',
    ]);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = unwrapOrThrow(
      await b.customers.list({
        organizationId: ORG_A,
        page: { limit: 2, cursor: page1.nextCursor ?? '' },
      }),
    );
    expect(page2.items.map((c) => c.snapshot().displayName)).toEqual(['Chitra Rao', 'Bharat Shah']);
    const page3 = unwrapOrThrow(
      await b.customers.list({
        organizationId: ORG_A,
        page: { limit: 2, cursor: page2.nextCursor ?? '' },
      }),
    );
    expect(page3.items.map((c) => c.snapshot().displayName)).toEqual(['Anita Desai']);
    expect(page3.nextCursor).toBeNull();
    const bad = await b.customers.list({ organizationId: ORG_A, page: { limit: 2, cursor: '!!' } });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');

    const byName = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, search: 'chitra', page: { limit: 10 } }),
    );
    expect(byName.items.map((c) => c.snapshot().displayName)).toEqual(['Chitra Rao']);
    const fuzzy = unwrapOrThrow(
      await b.customers.list({
        organizationId: ORG_A,
        search: 'Deepak Nayar',
        page: { limit: 10 },
      }),
    );
    expect(fuzzy.items.map((c) => c.snapshot().displayName)).toEqual(['Deepak Nair']);
    const byPhone = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, search: '32 13', page: { limit: 10 } }),
    );
    expect(byPhone.items.map((c) => c.snapshot().displayName)).toEqual(['Deepak Nair']);
    const byEmail = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, search: 'esha@', page: { limit: 10 } }),
    );
    expect(byEmail.items.map((c) => c.snapshot().displayName)).toEqual(['Esha Pillai']);
    const tagged = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, tags: ['ODD'], page: { limit: 10 } }),
    );
    expect(tagged.items.map((c) => c.snapshot().displayName)).toEqual([
      'Deepak Nair',
      'Bharat Shah',
    ]);
    const b2b = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, isB2b: true, page: { limit: 10 } }),
    );
    expect(b2b.items.map((c) => c.snapshot().displayName)).toEqual(['Esha Pillai']);
    const linked = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, linked: true, page: { limit: 10 } }),
    );
    expect(linked.items).toEqual([]);

    const anita = present(created[0], 'first customer');
    expect(anita.markDeleted(b.clock.now()).ok).toBe(true);
    unwrapOrThrow(await b.customers.save(anita));
    const live = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, page: { limit: 10 } }),
    );
    expect(live.items).toHaveLength(4);
    const all = unwrapOrThrow(
      await b.customers.list({ organizationId: ORG_A, includeInactive: true, page: { limit: 10 } }),
    );
    expect(all.items).toHaveLength(5);
    expect(all.items.find((c) => c.id === anita.id)?.status).toBe('deleted');
    // A deleted row no longer blocks its phone, and cannot be edited again.
    await insertCustomer(b, ORG_A, 'Anita again', { phone: '9876543210' });
    expect(anita.update({ displayName: 'x' }, b.clock.now()).ok).toBe(false);
  });

  it('groups near-duplicate names', async () => {
    const b = await factory();
    const a1 = await insertCustomer(b, ORG_A, 'Ravi Kumar', { phone: '9876543210' });
    const a2 = await insertCustomer(b, ORG_A, 'Ravi Kumarr', { phone: '9876543211' });
    await insertCustomer(b, ORG_A, 'Meera Iyer', { phone: '9876543212' });
    await insertCustomer(b, ORG_B, 'Ravi Kumar', { phone: '9876543210' });
    const groups = unwrapOrThrow(await b.customers.findDuplicateGroups(ORG_A, 10));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.customerIds).toEqual([a1.id, a2.id].sort());
    expect(groups[0]?.reason).toBe('similar_name');
    expect(groups[0]?.score ?? 0).toBeGreaterThan(0.5);
    expect(unwrapOrThrow(await b.customers.findDuplicateGroups(ORG_A, 0))).toEqual([]);
  });

  it('imports as one unit of work with per-row results', async () => {
    const b = await factory();
    const existing = await insertCustomer(b, ORG_A, 'Ravi', {
      phone: '9876543210',
      tags: ['old'],
      consent: { marketing: true },
    });
    const other = await insertCustomer(b, ORG_A, 'Meera', { email: 'meera@example.com' });
    b.bus.clear();
    const rows: ImportUpsertRow[] = [
      {
        rowNumber: 2,
        profile: profile({
          displayName: 'Ravi Kumar',
          phone: '+919876543210',
          email: 'ravi@example.com',
          tags: ['new'],
        }),
        explicitConsent: { whatsapp: true },
      },
      {
        rowNumber: 3,
        profile: profile({ displayName: 'Fresh', phone: '+919876543299' }),
        explicitConsent: {},
      },
      {
        rowNumber: 4,
        profile: profile({
          displayName: 'Ambiguous',
          phone: '+919876543210',
          email: 'meera@example.com',
        }),
        explicitConsent: {},
      },
    ];
    const results = unwrapOrThrow(await b.customers.upsertImport(ORG_A, rows, { actorId: USER_1 }));
    expect(results.map((r) => r.action)).toEqual(['updated', 'created', 'failed']);
    expect(results[0]?.customerId).toBe(existing.id);
    expect(results[2]?.error).toMatch(/CUSTOMER_DUPLICATE/);
    const updated = unwrapOrThrow(await b.customers.findById(ORG_A, existing.id));
    expect(updated?.snapshot()).toMatchObject({
      displayName: 'Ravi Kumar',
      email: 'ravi@example.com',
      tags: ['new', 'old'],
      consent: { marketing: true, whatsapp: true },
      version: 2,
    });
    const fresh = unwrapOrThrow(
      await b.customers.findById(ORG_A, results[1]?.customerId ?? existing.id),
    );
    expect(fresh?.snapshot()).toMatchObject({ displayName: 'Fresh', source: 'import' });
    expect(b.bus.ofName('CustomerCreated').map((e) => e.payload)).toEqual([
      { organizationId: ORG_A, customerId: fresh?.id, source: 'import' },
    ]);
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, other.id))?.version).toBe(1);
  });

  it('merges losers into the survivor: profile, addresses, stats and the event', async () => {
    const b = await factory();
    const survivor = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210', tags: ['vip'] });
    b.clock.advance(1000);
    const loser = await insertCustomer(b, ORG_A, 'Ravi K', {
      email: 'ravi@example.com',
      tags: ['old'],
      notes: 'from loser',
    });
    unwrapOrThrow(
      await b.addresses.insert(
        unwrapOrThrow(
          createAddress({
            id: b.ids.next(),
            customerId: loser.id,
            organizationId: ORG_A,
            actorId: USER_1,
            now: b.clock.now(),
            line1: '1 MG Road',
            city: 'Pune',
            isDefault: true,
          }),
        ),
      ),
    );
    const invoice = b.ids.next<'InvoiceId'>();
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: loser.id,
        invoiceId: invoice,
        grandTotal: Money.of(50_000, 'INR'),
        issuedAt: b.clock.now(),
      }),
    );
    b.bus.clear();
    const plan = unwrapOrThrow(planMerge(survivor.snapshot(), [loser.snapshot()]));
    const merged = unwrapOrThrow(
      await b.customers.merge(plan, { actorId: USER_1, correlationId: 'corr-merge' }),
    );
    expect(merged.snapshot()).toMatchObject({
      id: survivor.id,
      phone: '+919876543210',
      email: 'ravi@example.com',
      tags: ['old', 'vip'],
      notes: 'from loser',
      version: 2,
      status: 'active',
    });
    const retired = unwrapOrThrow(await b.customers.findById(ORG_A, loser.id));
    expect(retired?.snapshot()).toMatchObject({ status: 'merged', mergedIntoId: survivor.id });
    expect(retired?.snapshot().deletedAt).not.toBeNull();
    const addresses = unwrapOrThrow(await b.addresses.listForCustomer(ORG_A, survivor.id));
    expect(addresses.map((a) => [a.city, a.isDefault])).toEqual([['Pune', false]]);
    const stats = unwrapOrThrow(await b.stats.get(ORG_A, survivor.id));
    expect(stats?.visitCount).toBe(1);
    expect(stats?.lifetimeSpend.amount).toBe(50_000n);
    expect(unwrapOrThrow(await b.stats.get(ORG_A, loser.id))).toBeNull();
    const events = b.bus.ofName('CustomerMerged');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      organizationId: ORG_A,
      survivorCustomerId: survivor.id,
      mergedCustomerIds: [loser.id],
    });
    expect(events[0]?.correlationId).toBe('corr-merge');
    // The freed email can now be reused, and a retired loser cannot be merged again.
    await insertCustomer(b, ORG_A, 'Reuse', { email: 'ravi2@example.com' });
    const again = await b.customers.merge(plan, { actorId: USER_1 });
    expect(!again.ok && again.error.code).toBe('CUSTOMER_MERGE_INVALID');
    const missing = await b.customers.merge(
      { ...plan, loserIds: [b.ids.next()] },
      { actorId: USER_1 },
    );
    expect(!missing.ok && missing.error.code).toBe('CUSTOMER_NOT_FOUND');
  });

  it('refuses a merge planned from rows that changed since, instead of overwriting the edit', async () => {
    const b = await factory();
    const survivor = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const loser = await insertCustomer(b, ORG_A, 'Ravi K', { email: 'ravi@example.com' });
    const plan = unwrapOrThrow(planMerge(survivor.snapshot(), [loser.snapshot()]));
    expect(plan.expectedVersions).toEqual({ [survivor.id]: 1, [loser.id]: 1 });
    // A colleague changes the survivor's phone between planning and merging.
    expect(survivor.update({ phone: '9876543299' }, b.clock.now()).ok).toBe(true);
    unwrapOrThrow(await b.customers.save(survivor));
    b.bus.clear();
    const stale = await b.customers.merge(plan, { actorId: USER_1 });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const kept = unwrapOrThrow(await b.customers.findById(ORG_A, survivor.id));
    expect(kept?.snapshot()).toMatchObject({ phone: '+919876543299', version: 2 });
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, loser.id))?.status).toBe('active');
    expect(b.bus.ofName('CustomerMerged')).toEqual([]);
    // Replanned from the current rows, the merge goes through; a loser named twice is merged once.
    const fresh = unwrapOrThrow(
      planMerge(present(kept, 'survivor').snapshot(), [loser.snapshot()]),
    );
    const merged = unwrapOrThrow(
      await b.customers.merge({ ...fresh, loserIds: [loser.id, loser.id] }, { actorId: USER_1 }),
    );
    expect(merged.snapshot()).toMatchObject({
      phone: '+919876543299',
      email: 'ravi@example.com',
      version: 3,
    });
    expect(b.bus.ofName('CustomerMerged').map((e) => e.payload.mergedCustomerIds)).toEqual([
      [loser.id],
    ]);
  });

  it('maps linked customers to users', async () => {
    const b = await factory();
    const linked = await insertCustomer(b, ORG_A, 'Linked', { phone: '9876543210' });
    const unlinked = await insertCustomer(b, ORG_A, 'Unlinked', { phone: '9876543211' });
    await linkViaOtp(b, USER_2, { type: 'phone', value: '+919876543210' });
    const map = unwrapOrThrow(await b.customers.findUserIds([linked.id, unlinked.id]));
    expect([...map.entries()]).toEqual([[linked.id, USER_2]]);
    expect(unwrapOrThrow(await b.customers.findUserIds([]))).toEqual(new Map());
  });
};
