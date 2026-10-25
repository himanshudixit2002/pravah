import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from './customer';
import { planMerge } from './merge';

let n = 0;
function props(overrides: Partial<CustomerProps> = {}): CustomerProps {
  n += 1;
  return {
    id: asId(`cccccccc-0000-4000-8000-${n.toString(16).padStart(12, '0')}`),
    organizationId: WELL_KNOWN.organizationA,
    displayName: `Customer ${n}`,
    phone: null,
    email: null,
    gstin: null,
    isB2b: false,
    birthday: null,
    tags: [],
    notes: null,
    consent: { marketing: false, whatsapp: false },
    userId: null,
    linkedAt: null,
    mergedIntoId: null,
    source: 'manual',
    status: 'active',
    version: 1,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date(`2026-01-0${n}T00:00:00.000Z`),
    createdBy: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('planMerge', () => {
  it('keeps survivor values and fills gaps from the newest loser first', () => {
    const survivor = props({
      phone: '+919876543210',
      tags: ['vip'],
      notes: 'S',
      consent: { marketing: true, whatsapp: false },
    });
    const older = props({
      email: 'old@example.com',
      birthday: '1990-01-01',
      tags: ['a'],
      notes: 'O',
      consent: { marketing: false, whatsapp: true },
    });
    const newer = props({
      email: 'new@example.com',
      gstin: '27AAPFU0939F1ZV',
      isB2b: true,
      tags: ['b', 'vip'],
      updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    const plan = planMerge(survivor, [older, newer]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.value.loserIds).toEqual([newer.id, older.id]);
    expect(plan.value.profile).toEqual({
      displayName: survivor.displayName,
      phone: '+919876543210',
      email: 'new@example.com',
      gstin: '27AAPFU0939F1ZV',
      isB2b: true,
      birthday: '1990-01-01',
      tags: ['a', 'b', 'vip'],
      notes: 'S\nO',
      consent: { marketing: true, whatsapp: false },
    });
  });

  it('rejects invalid plans', () => {
    const survivor = props();
    const expectInvalid = (losers: CustomerProps[], s: CustomerProps = survivor) => {
      const r = planMerge(s, losers);
      expect(!r.ok && r.error.code).toBe('CUSTOMER_MERGE_INVALID');
    };
    expectInvalid([]);
    expectInvalid([survivor]);
    const twin = props();
    expectInvalid([twin, twin]);
    expectInvalid([props({ organizationId: WELL_KNOWN.organizationB })]);
    expectInvalid([props({ status: 'merged', deletedAt: new Date() })]);
    expectInvalid([props()], props({ status: 'deleted', deletedAt: new Date() }));
    expectInvalid(Array.from({ length: 21 }, () => props()));
    expectInvalid([props({ userId: WELL_KNOWN.ownerB })], props({ userId: WELL_KNOWN.ownerA }));
    const sameUser = planMerge(props({ userId: WELL_KNOWN.ownerA }), [
      props({ userId: WELL_KNOWN.ownerA }),
    ]);
    expect(sameUser.ok).toBe(true);
    const notesEmpty = planMerge(props(), [props()]);
    expect(notesEmpty.ok && notesEmpty.value.profile.notes).toBeNull();
  });

  it('refuses to drop notes that no longer fit instead of truncating them', () => {
    const long = planMerge(props({ notes: 'a'.repeat(3000) }), [
      props({ notes: 'b'.repeat(2000) }),
    ]);
    expect(!long.ok && long.error.code).toBe('CUSTOMER_MERGE_INVALID');
    expect(!long.ok && long.error.details).toMatchObject({ max: 5000, length: 5001 });
    const fits = planMerge(props({ notes: 'a'.repeat(2999) }), [
      props({ notes: 'b'.repeat(2000) }),
    ]);
    expect(fits.ok && fits.value.profile.notes?.length).toBe(5000);
  });

  it('records the version of every row it planned from', () => {
    const survivor = props({ version: 4 });
    const loser = props({ version: 7 });
    const plan = planMerge(survivor, [loser]);
    expect(plan.ok && plan.value.expectedVersions).toEqual({
      [survivor.id]: 4,
      [loser.id]: 7,
    });
  });
});
