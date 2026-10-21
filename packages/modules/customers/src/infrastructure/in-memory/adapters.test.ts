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
import { createInMemoryCustomers } from '../factories';
import { WebCryptoOtpHasher } from '../otp-hasher';

function bundle(): CustomersAdapterBundle {
  const harness = createTestHarness();
  const clock: FixedClock = harness.clock;
  const ids = new SequentialIdGenerator();
  const hasher = new WebCryptoOtpHasher();
  const module = createInMemoryCustomers({ clock, ids, publisher: harness.bus, hasher });
  return {
    customers: module.fakes.customers,
    addresses: module.fakes.addresses,
    segments: module.fakes.segments,
    stats: module.fakes.stats,
    facts: module.fakes.facts,
    links: module.fakes.links,
    hasher,
    bus: harness.bus,
    clock,
    ids,
    actAs: () => undefined,
    registerOrganization: (id, slug, name) =>
      module.fakes.store.registerOrganization(id, { slug, name }),
  };
}

describeContract('CustomerRepository', bundle, customerRepositoryContract, 'in-memory');
describeContract('AddressRepository', bundle, addressRepositoryContract, 'in-memory');
describeContract('SegmentRepository', bundle, segmentRepositoryContract, 'in-memory');
describeContract(
  'CustomerStatsRepository + CustomerFactsReader',
  bundle,
  statsRepositoryContract,
  'in-memory',
);
describeContract('LinkVerificationRepository', bundle, linkVerificationContract, 'in-memory');
