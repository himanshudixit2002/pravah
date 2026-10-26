import { SequentialIdGenerator, asId, type FixedClock } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, describeContract } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { type CustomerProps } from '../../domain/customer';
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
import { matchesSearch } from './customer-repository';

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

describe('matchesSearch', () => {
  const ravi: CustomerProps = {
    id: asId('cccccccc-0000-4000-8000-000000000001'),
    organizationId: WELL_KNOWN.organizationA,
    displayName: 'Ravi Kumar',
    phone: '+919876543210',
    email: 'ravi@example.com',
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
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdBy: null,
    deletedAt: null,
  };

  it('matches names, emails and, for phone-like queries only, phone digits (as customers_search)', () => {
    expect(matchesSearch(ravi, 'ravi')).toBe(true);
    expect(matchesSearch(ravi, 'Ravi Kumaar')).toBe(true);
    expect(matchesSearch(ravi, 'ravi@')).toBe(true);
    expect(matchesSearch(ravi, '98765 43210')).toBe(true);
    expect(matchesSearch(ravi, '(987) 654-3210')).toBe(true);
    expect(matchesSearch(ravi, '+91 98765')).toBe(true);
    // Wildcards, a bare "+" and words with digits never reach the phone column.
    expect(matchesSearch(ravi, '_')).toBe(false);
    expect(matchesSearch(ravi, '%')).toBe(false);
    expect(matchesSearch(ravi, '+')).toBe(false);
    expect(matchesSearch(ravi, 'flat 98')).toBe(false);
  });
});
