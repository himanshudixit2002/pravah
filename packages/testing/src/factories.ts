import {
  Email,
  Money,
  Phone,
  SequentialIdGenerator,
  asId,
  type BranchId,
  type CustomerId,
  type Id,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';

/** Deterministic ids for tests. Call `resetIds()` in `beforeEach` when exact ids matter. */
export const testIds = new SequentialIdGenerator();

export function resetIds(): void {
  testIds.reset();
}

export function nextId<B extends string>(): Id<B> {
  return testIds.next<B>();
}

export const WELL_KNOWN = {
  organizationA: asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as OrganizationId,
  organizationB: asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') as OrganizationId,
  ownerA: asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId,
  ownerB: asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001') as UserId,
  customer1: asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001') as CustomerId,
  branchA: asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as BranchId,
} as const;

export const money = {
  inr: (major: string | number) => Money.fromMajor(major, 'INR'),
  paise: (minor: bigint | number) => Money.of(minor, 'INR'),
  zero: () => Money.zero('INR'),
};

export function anEmail(local = 'tester'): Email {
  return Email.unsafe(`${local}@example.com`);
}

export function aPhone(last4 = '4321'): Phone {
  return Phone.unsafe(`98765${last4}`.padEnd(10, '0').slice(0, 10));
}

export function isoAt(iso: string): Date {
  return new Date(iso);
}
