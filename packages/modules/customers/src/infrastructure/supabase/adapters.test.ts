import { SequentialIdGenerator, asId, unwrapOrThrow, type FixedClock } from '@pravah/kernel';
import { createTestHarness, describeContract } from '@pravah/testing';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createLinkVerification } from '../../domain/link-verification';
import {
  addressRepositoryContract,
  customerRepositoryContract,
  linkVerificationContract,
  segmentRepositoryContract,
  statsRepositoryContract,
  type CustomersAdapterBundle,
} from '../__contracts__';
import { createSupabaseCustomers } from '../factories';
import { MockContactVerificationSender } from '../mocks/contact-verification-sender';
import { WebCryptoOtpHasher } from '../otp-hasher';
import { SupabaseAddressRepository } from './address-repository';
import { FUNCTIONS, TABLES, asSupabaseLike } from './client';
import { SupabaseCustomerRepository } from './customer-repository';
import { SupabaseCustomerFactsReader } from './facts-reader';
import { FakeSupabase } from './fake-supabase';
import { SupabaseLinkVerificationRepository } from './link-verification-repository';
import { SupabaseSegmentRepository } from './segment-repository';
import { SupabaseCustomerStatsRepository } from './stats-repository';

/**
 * Wired as production wires it: member and customer calls go through the session client (`actAs` sets
 * `auth.uid()`, as the app's per-request client does); the stats facts (event worker) and the two
 * server-only linking writes go through the service-role client.
 */
function bundle(): CustomersAdapterBundle {
  const harness = createTestHarness();
  const clock: FixedClock = harness.clock;
  const ids = new SequentialIdGenerator();
  const hasher = new WebCryptoOtpHasher();
  const db = new FakeSupabase({ clock, ids, publisher: harness.bus, hasher });
  const service = db.serviceClient();
  return {
    customers: new SupabaseCustomerRepository(db),
    addresses: new SupabaseAddressRepository(db),
    segments: new SupabaseSegmentRepository(db),
    stats: new SupabaseCustomerStatsRepository(service),
    facts: new SupabaseCustomerFactsReader(db),
    links: new SupabaseLinkVerificationRepository(db, service),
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

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const USER = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001');

describe('server-only functions (ADR-0074)', () => {
  it('refuse the caller session: a user cannot store a code hash, link by QR or record sales', async () => {
    const hasher = new WebCryptoOtpHasher();
    const db = new FakeSupabase({ hasher });
    db.authenticateAs(USER);
    const asUser = new SupabaseLinkVerificationRepository(db, db);
    const verification = createLinkVerification({
      id: asId('cccccccc-0000-4000-8000-000000000001'),
      userId: USER,
      contact: { type: 'phone', value: '+919876543210' },
      otpHash: await hasher.sha256Hex('chosen by the caller'),
      now: new Date(),
    });
    const started = await asUser.start(verification);
    expect(!started.ok && started.error.code).toBe('FORBIDDEN');
    const qr = await asUser.linkByQr(
      USER,
      asId('cccccccc-0000-4000-8000-000000000002'),
      'invoice_qr',
      {
        actorId: USER,
      },
    );
    expect(!qr.ok && qr.error.code).toBe('FORBIDDEN');
    const stats = await new SupabaseCustomerStatsRepository(db).recordInvoicePaid({
      organizationId: ORG,
      customerId: asId('cccccccc-0000-4000-8000-000000000003'),
      invoiceId: asId('cccccccc-0000-4000-8000-000000000004'),
    });
    expect(!stats.ok && stats.error.code).toBe('FORBIDDEN');
    expect(db.store.verifications.size).toBe(0);
  });

  it('pass the user id explicitly: the service role has no session of its own', async () => {
    const hasher = new WebCryptoOtpHasher();
    const db = new FakeSupabase({ hasher });
    const service = db.serviceClient();
    const confirm = await service.rpc(FUNCTIONS.confirmLink, {
      p_verification_id: 'cccccccc-0000-4000-8000-000000000001',
      p_otp: '123456',
    });
    expect(confirm.error?.code).toBe('28000');
    const mine = await service.rpc(FUNCTIONS.myLinkedBusinesses, {});
    expect(mine.error?.code).toBe('28000');
    expect(
      unwrapOrThrow(
        await new SupabaseCustomerStatsRepository(service).get(
          ORG,
          asId('cccccccc-0000-4000-8000-000000000003'),
        ),
      ),
    ).toBeNull();
  });
});

describe('real supabase-js client', () => {
  it('wires the module over real clients without touching the network', () => {
    const real = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const service = createClient('http://127.0.0.1:54321', 'service-role-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const like = asSupabaseLike(real);
    const chain = like
      .from(TABLES.customers)
      .select('*')
      .eq('organization_id', ORG)
      .in('status', ['active'])
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1);
    expect(typeof chain.then).toBe('function');
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof like.from(TABLES.addresses).insert({}).select).toBe('function');
    expect(typeof like.from(TABLES.customers).update({}).eq).toBe('function');
    expect(typeof like.rpc(FUNCTIONS.search, {}).then).toBe('function');
    const module = createSupabaseCustomers({
      client: like,
      serviceClient: asSupabaseLike(service),
      sender: new MockContactVerificationSender(),
    });
    expect(module.deps.customers).toBeInstanceOf(SupabaseCustomerRepository);
    expect(module.deps.addresses).toBeInstanceOf(SupabaseAddressRepository);
    expect(module.deps.segments).toBeInstanceOf(SupabaseSegmentRepository);
    expect(module.deps.stats).toBeInstanceOf(SupabaseCustomerStatsRepository);
    expect(module.deps.facts).toBeInstanceOf(SupabaseCustomerFactsReader);
    expect(module.deps.links).toBeInstanceOf(SupabaseLinkVerificationRepository);
  });
});
