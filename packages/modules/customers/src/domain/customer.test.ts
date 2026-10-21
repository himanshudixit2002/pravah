import { asId, type CustomerId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { Customer, type CreateCustomerInput } from './customer';
import { canTransition, transition } from './state-machine';

const NOW = new Date('2026-04-01T09:00:00.000Z');
const LATER = new Date('2026-04-02T09:00:00.000Z');
let counter = 0;
function customerId(): CustomerId {
  counter += 1;
  return asId<'CustomerId'>(`cccccccc-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
}

function createInput(overrides: Partial<CreateCustomerInput> = {}): CreateCustomerInput {
  return {
    id: customerId(),
    organizationId: WELL_KNOWN.organizationA,
    source: 'manual',
    actorId: WELL_KNOWN.ownerA,
    now: NOW,
    eventId: '20000000-0000-4000-8000-000000000001',
    displayName: '  Ravi   Kumar ',
    phone: '98765 43210',
    email: 'Ravi@Example.com',
    ...overrides,
  };
}

function aCustomer(overrides: Partial<CreateCustomerInput> = {}): Customer {
  const r = Customer.create(createInput(overrides));
  if (!r.ok) throw new Error(r.error.toString());
  return r.value;
}

describe('Customer.create', () => {
  it('normalises the profile and raises CustomerCreated', () => {
    const customer = aCustomer({ tags: ['VIP', ' vip ', 'Regular'], gstin: '27aapfu0939f1zv' });
    const s = customer.snapshot();
    expect(s.displayName).toBe('Ravi Kumar');
    expect(s.phone).toBe('+919876543210');
    expect(s.email).toBe('ravi@example.com');
    expect(s.tags).toEqual(['regular', 'vip']);
    expect(s.gstin).toBe('27AAPFU0939F1ZV');
    expect(s.isB2b).toBe(true);
    expect(s.status).toBe('active');
    expect(s.consent).toEqual({ marketing: false, whatsapp: false });
    expect(s.version).toBe(1);
    const events = customer.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: 'CustomerCreated',
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      payload: { customerId: customer.id, source: 'manual' },
    });
    expect(customer.pullEvents()).toEqual([]);
    expect(customer.contacts()).toEqual([
      { type: 'phone', value: '+919876543210' },
      { type: 'email', value: 'ravi@example.com' },
    ]);
  });

  it('rejects bad input', () => {
    expect(Customer.create(createInput({ displayName: '   ' })).ok).toBe(false);
    expect(Customer.create(createInput({ phone: '12345' })).ok).toBe(false);
    expect(Customer.create(createInput({ email: 'not-an-email' })).ok).toBe(false);
    const gstin = Customer.create(createInput({ gstin: 'nope' }));
    expect(!gstin.ok && gstin.error.code).toBe('CUSTOMER_GSTIN_INVALID');
    expect(Customer.create(createInput({ birthday: '2026-02-30' })).ok).toBe(false);
    expect(Customer.create(createInput({ birthday: '1-2-3' })).ok).toBe(false);
    expect(Customer.create(createInput({ tags: ['x'.repeat(41)] })).ok).toBe(false);
    expect(
      Customer.create(createInput({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })).ok,
    ).toBe(false);
    expect(Customer.create(createInput({ notes: 'x'.repeat(5001) })).ok).toBe(false);
    expect(Customer.create(createInput({ displayName: 'x'.repeat(121) })).ok).toBe(false);
  });

  it('allows a walk-in without contacts and blank strings as null', () => {
    const c = aCustomer({ phone: '  ', email: null, birthday: '', gstin: '' });
    expect(c.snapshot()).toMatchObject({
      phone: null,
      email: null,
      birthday: null,
      gstin: null,
      isB2b: false,
    });
    expect(c.contacts()).toEqual([]);
  });
});

describe('Customer behaviour', () => {
  it('updates keeping omitted fields', () => {
    const c = aCustomer();
    expect(c.update({ displayName: 'R. Kumar', birthday: '1990-05-14' }, LATER).ok).toBe(true);
    expect(c.snapshot()).toMatchObject({
      displayName: 'R. Kumar',
      phone: '+919876543210',
      birthday: '1990-05-14',
      updatedAt: LATER,
    });
    expect(c.update({ phone: null }, LATER).ok).toBe(true);
    expect(c.snapshot().phone).toBeNull();
    expect(c.update({ email: 'bad' }, LATER).ok).toBe(false);
  });

  it('adds and removes tags, appends notes, sets consent', () => {
    const c = aCustomer({ tags: ['vip'] });
    expect(c.addTags(['Loyal', 'vip'], LATER).ok).toBe(true);
    expect(c.snapshot().tags).toEqual(['loyal', 'vip']);
    expect(c.removeTags(['VIP'], LATER).ok).toBe(true);
    expect(c.snapshot().tags).toEqual(['loyal']);
    expect(c.appendNote('  Prefers   evening delivery ', LATER).ok).toBe(true);
    expect(c.appendNote('Second', LATER).ok).toBe(true);
    expect(c.snapshot().notes).toBe('[2026-04-02] Prefers evening delivery\n[2026-04-02] Second');
    expect(c.appendNote('   ', LATER).ok).toBe(false);
    expect(c.appendNote('x'.repeat(1001), LATER).ok).toBe(false);
    expect(c.setConsent({ whatsapp: true }, LATER).ok).toBe(true);
    expect(c.snapshot().consent).toEqual({ marketing: false, whatsapp: true });
  });

  it('refuses to overflow notes', () => {
    const c = aCustomer({ notes: 'x'.repeat(4990) });
    expect(c.appendNote('this will not fit', LATER).ok).toBe(false);
  });

  it('links once and raises CustomerLinked', () => {
    const c = aCustomer();
    c.pullEvents();
    const meta = { eventId: '20000000-0000-4000-8000-000000000002' };
    expect(c.link(WELL_KNOWN.ownerB, 'phone_otp', LATER, meta).ok).toBe(true);
    expect(c.userId).toBe(WELL_KNOWN.ownerB);
    const events = c.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: 'CustomerLinked',
      payload: { userId: WELL_KNOWN.ownerB, via: 'phone_otp', linkedAt: LATER.toISOString() },
    });
    expect(c.link(WELL_KNOWN.ownerB, 'email_otp', LATER, meta).ok).toBe(true);
    expect(c.pullEvents()).toEqual([]);
    const other = c.link(WELL_KNOWN.ownerA, 'email_otp', LATER, meta);
    expect(!other.ok && other.error.code).toBe('CUSTOMER_ALREADY_LINKED');
  });

  it('follows the state machine', () => {
    const c = aCustomer();
    const survivor = customerId();
    expect(c.markMerged(survivor, LATER).ok).toBe(true);
    expect(c.snapshot()).toMatchObject({
      status: 'merged',
      mergedIntoId: survivor,
      deletedAt: LATER,
    });
    expect(c.isActive()).toBe(false);
    expect(c.markDeleted(LATER).ok).toBe(false);
    expect(c.update({ displayName: 'x' }, LATER).ok).toBe(false);
    const u = c.update({ displayName: 'x' }, LATER);
    expect(!u.ok && u.error.code).toBe('CUSTOMER_NOT_ACTIVE');
    expect(c.addTags(['a'], LATER).ok).toBe(false);
    expect(c.link(WELL_KNOWN.ownerA, 'invoice_qr', LATER, { eventId: 'x' }).ok).toBe(false);
    const d = aCustomer();
    expect(d.markDeleted(LATER).ok).toBe(true);
    expect(d.status).toBe('deleted');
    expect(d.markMerged(survivor, LATER).ok).toBe(false);
  });

  it('rehydrates and snapshots defensively', () => {
    const c = aCustomer({ tags: ['a'] });
    const snap = c.snapshot();
    const copy = Customer.rehydrate(snap);
    expect(copy.snapshot()).toEqual(snap);
    expect(copy.profile().tags).toEqual(['a']);
    expect(copy.version).toBe(1);
    expect(copy.organizationId).toBe(WELL_KNOWN.organizationA);
  });
});

describe('state machine', () => {
  it('only active moves', () => {
    expect(canTransition('active', 'merge')).toBe(true);
    expect(canTransition('active', 'delete')).toBe(true);
    expect(canTransition('merged', 'delete')).toBe(false);
    expect(canTransition('deleted', 'merge')).toBe(false);
    const t = transition('merged', 'merge');
    expect(!t.ok && t.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(transition('active', 'delete')).toEqual({ ok: true, value: 'deleted' });
  });
});
