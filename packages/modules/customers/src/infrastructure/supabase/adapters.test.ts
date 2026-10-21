import { SequentialIdGenerator, type FixedClock } from '@pravah/kernel';
import { createTestHarness, describeContract } from '@pravah/testing';
import {
  addressRepositoryContract,
  customerRepositoryContract,
  linkVerificationContract,
  segmentRepositoryContract,
  statsRepositoryContract,
  type CustomersAdapterBundle,
} from '../__contracts__';
import { WebCryptoOtpHasher } from '../otp-hasher';
import { SupabaseAddressRepository } from './address-repository';
import { SupabaseCustomerRepository } from './customer-repository';
import { SupabaseCustomerFactsReader } from './facts-reader';
import { FakeSupabase } from './fake-supabase';
import { SupabaseLinkVerificationRepository } from './link-verification-repository';
import { SupabaseSegmentRepository } from './segment-repository';
import { SupabaseCustomerStatsRepository } from './stats-repository';

/**
 * The SQL functions read `auth.uid()`; the suites pass user ids explicitly and call `actAs` first,
 * which is exactly what the app's per-request client does.
 */
function bundle(): CustomersAdapterBundle {
  const harness = createTestHarness();
  const clock: FixedClock = harness.clock;
  const ids = new SequentialIdGenerator();
  const hasher = new WebCryptoOtpHasher();
  const db = new FakeSupabase({ clock, ids, publisher: harness.bus, hasher });
  return {
    customers: new SupabaseCustomerRepository(db),
    addresses: new SupabaseAddressRepository(db),
    segments: new SupabaseSegmentRepository(db),
    stats: new SupabaseCustomerStatsRepository(db),
    facts: new SupabaseCustomerFactsReader(db),
    links: new SupabaseLinkVerificationRepository(db),
    hasher,
    bus: harness.bus,
    clock,
    ids,
    actAs: (userId) => db.authenticateAs(userId),
    registerOrganization: (id, slug, name) => db.store.registerOrganization(id, { slug, name }),
  };
}

const ADAPTER = 'supabase over FakeSupabase';
describeContract('CustomerRepository', bundle, customerRepositoryContract, ADAPTER);
describeContract('AddressRepository', bundle, addressRepositoryContract, ADAPTER);
describeContract('SegmentRepository', bundle, segmentRepositoryContract, ADAPTER);
describeContract(
  'CustomerStatsRepository + CustomerFactsReader',
  bundle,
  statsRepositoryContract,
  ADAPTER,
);
describeContract('LinkVerificationRepository', bundle, linkVerificationContract, ADAPTER);
