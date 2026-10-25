import { type InMemoryEventBus } from '@pravah/events';
import {
  type FixedClock,
  type IdGenerator,
  type OrganizationId,
  type UserId,
  unwrapOrThrow,
} from '@pravah/kernel';
import { type Contact } from '../../domain/contact';
import { Customer, type CreateCustomerInput } from '../../domain/customer';
import {
  createLinkVerification,
  otpHashInput,
  type LinkVerificationProps,
} from '../../domain/link-verification';
import {
  type AddressRepository,
  type CustomerFactsReader,
  type CustomerRepository,
  type CustomerStatsRepository,
  type LinkVerificationRepository,
  type OtpHasher,
  type SegmentRepository,
} from '../../domain/ports';

/**
 * Every port of the module over one storage, plus the fakes the suites need to drive user-scoped
 * writes and to observe events. In-memory and Supabase-over-FakeSupabase both provide it.
 */
export interface CustomersAdapterBundle {
  readonly customers: CustomerRepository;
  readonly addresses: AddressRepository;
  readonly segments: SegmentRepository;
  readonly stats: CustomerStatsRepository;
  readonly facts: CustomerFactsReader;
  readonly links: LinkVerificationRepository;
  readonly hasher: OtpHasher;
  readonly bus: InMemoryEventBus;
  readonly clock: FixedClock;
  readonly ids: IdGenerator;
  /** Sets the acting user for user-scoped writes (`auth.uid()` in SQL); a no-op for in-memory adapters. */
  actAs(userId: UserId | null): void;
  /** Registers what `listLinkedBusinesses` joins from `organizations`. */
  registerOrganization(id: OrganizationId, slug: string, name: string): void;
}

export const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as OrganizationId;
export const ORG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' as OrganizationId;
export const USER_1 = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
export const USER_2 = 'bbbbbbbb-0000-4000-8000-000000000001' as UserId;

export type CustomerOverrides = Partial<Omit<CreateCustomerInput, 'id' | 'eventId'>>;

/** Narrows a value a suite just stored; a missing one is a broken fixture, so it throws. */
export function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what} to be present`);
  return value;
}

/** Creates and inserts a live customer; throws on any failure so suites read linearly. */
export async function insertCustomer(
  bundle: CustomersAdapterBundle,
  organizationId: OrganizationId,
  displayName: string,
  overrides: CustomerOverrides = {},
): Promise<Customer> {
  const customer = unwrapOrThrow(
    Customer.create({
      id: bundle.ids.next<'CustomerId'>(),
      organizationId,
      source: 'manual',
      actorId: USER_1,
      now: bundle.clock.now(),
      eventId: bundle.ids.next(),
      displayName,
      ...overrides,
    }),
  );
  bundle.actAs(USER_1);
  unwrapOrThrow(await bundle.customers.insert(customer));
  return customer;
}

/** Links every row holding `contact` to `userId` the only way linking happens: a confirmed code. */
export async function linkViaOtp(
  bundle: CustomersAdapterBundle,
  userId: UserId,
  contact: Contact,
): Promise<void> {
  const verification = await startVerification(bundle, userId, contact, '123456');
  unwrapOrThrow(await bundle.links.confirm(verification.id, userId, '123456', { actorId: userId }));
}

export interface VerificationOverrides {
  readonly ttlSeconds?: number;
  readonly maxAttempts?: number;
}

/** A verification whose hash matches `otp`, exactly as the use case builds it (not stored yet). */
export async function buildVerification(
  bundle: CustomersAdapterBundle,
  userId: UserId,
  contact: Contact,
  otp: string,
  overrides: VerificationOverrides = {},
): Promise<LinkVerificationProps> {
  const id = bundle.ids.next<'LinkVerificationId'>();
  return createLinkVerification({
    id,
    userId,
    contact,
    otpHash: await bundle.hasher.sha256Hex(otpHashInput(id, otp)),
    now: bundle.clock.now(),
    ttlSeconds: overrides.ttlSeconds,
    maxAttempts: overrides.maxAttempts,
  });
}

/** Stores a verification whose hash matches `otp`; throws when the adapter refuses it. */
export async function startVerification(
  bundle: CustomersAdapterBundle,
  userId: UserId,
  contact: Contact,
  otp: string,
  overrides: VerificationOverrides = {},
): Promise<LinkVerificationProps> {
  const verification = await buildVerification(bundle, userId, contact, otp, overrides);
  bundle.actAs(userId);
  unwrapOrThrow(await bundle.links.start(verification));
  return verification;
}
