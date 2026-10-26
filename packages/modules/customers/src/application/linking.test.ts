import {
  CommonErrors,
  SequentialIdGenerator,
  createActorContext,
  unwrapOrThrow,
  type ActorContext,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, type TestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { type LinkVerificationDto } from '../contracts';
import { createInMemoryCustomers, type InMemoryCustomers } from '../infrastructure/factories';

const ORG_A = WELL_KNOWN.organizationA;
const ORG_B = WELL_KNOWN.organizationB;
const ORG_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' as OrganizationId;
const OWNER_C = 'cccccccc-0000-4000-8000-00000000c0c0' as UserId;
const SHOPPER = 'cccccccc-0000-4000-8000-00000000c001' as UserId;

let harness: TestHarness;
let module: InMemoryCustomers;
let shopper: ActorContext;

function business(organizationId: OrganizationId, actorId: UserId): ActorContext {
  return createActorContext({
    organizationId,
    actorId,
    permissions: '*',
    clock: harness.clock,
    logger: harness.logger,
  });
}

async function recordCustomer(
  ctx: ActorContext,
  displayName: string,
  contact: { phone?: string; email?: string },
): Promise<CustomerId> {
  const created = unwrapOrThrow(
    await module.useCases.createCustomer.execute({ displayName, ...contact }, ctx),
  );
  return created.customer.id as CustomerId;
}

beforeEach(async () => {
  harness = createTestHarness();
  module = createInMemoryCustomers({
    clock: harness.clock,
    ids: new SequentialIdGenerator(),
    random: harness.random,
    publisher: harness.bus,
  });
  module.fakes.store.registerOrganization(ORG_A, { slug: 'kirana-a', name: 'Kirana A' });
  module.fakes.store.registerOrganization(ORG_B, { slug: 'cafe-b', name: 'Cafe B' });
  module.fakes.store.registerOrganization(ORG_C, { slug: 'salon-c', name: 'Salon C' });
  shopper = createActorContext({
    actorId: SHOPPER,
    permissions: [],
    correlationId: 'corr-link',
    clock: harness.clock,
    logger: harness.logger,
  });
  await recordCustomer(business(ORG_A, WELL_KNOWN.ownerA), 'Ravi', { phone: '9876543210' });
  await recordCustomer(business(ORG_B, WELL_KNOWN.ownerB), 'R. Kumar', {
    phone: '9876543210',
    email: 'ravi@example.com',
  });
  harness.bus.clear();
});

async function start(contact: string): Promise<LinkVerificationDto> {
  return unwrapOrThrow(await module.useCases.startLinkVerification.execute({ contact }, shopper));
}

describe('StartLinkVerification', () => {
  it('sends a code only when some business recorded the contact, revealing nothing else', async () => {
    const started = await start('98765 43210');
    expect(started).toMatchObject({
      contactType: 'phone',
      contactMasked: '+91 98XXX XX210',
      attempts: 0,
      maxAttempts: 5,
      verifiedAt: null,
    });
    expect(started).not.toHaveProperty('otp');
    expect(new Date(started.expiresAt).getTime() - harness.clock.now().getTime()).toBe(
      10 * 60 * 1000,
    );
    expect(module.fakes.sender.sent).toHaveLength(1);
    const sent = module.fakes.sender.sent[0];
    expect(sent?.message.contact).toEqual({ type: 'phone', value: '+919876543210' });
    expect(sent?.message.otp).toMatch(/^\d{6}$/);
    expect(sent?.rendered.text).toContain(sent?.message.otp ?? 'never');
    expect(sent?.rendered.text).not.toMatch(/Kirana|Cafe/);
    const noMatch = await module.useCases.startLinkVerification.execute(
      { contact: 'nobody@example.com' },
      shopper,
    );
    expect(!noMatch.ok && noMatch.error.code).toBe('LINK_NO_MATCH');
    const invalid = await module.useCases.startLinkVerification.execute(
      { contact: 'abc' },
      shopper,
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const anonymous = await module.useCases.startLinkVerification.execute(
      { contact: '9876543210' },
      createActorContext({ clock: harness.clock, logger: harness.logger }),
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });

  it('rate-limits starts to three per hour and surfaces delivery failures', async () => {
    await start('9876543210');
    await start('ravi@example.com');
    await start('9876543210');
    const fourth = await module.useCases.startLinkVerification.execute(
      { contact: '9876543210' },
      shopper,
    );
    expect(!fourth.ok && fourth.error.code).toBe('LINK_RATE_LIMITED');
    harness.clock.advance(61 * 60 * 1000);
    module.fakes.sender.failWith = CommonErrors.Unexpected({ provider: 'down' });
    const failed = await module.useCases.startLinkVerification.execute(
      { contact: '9876543210' },
      shopper,
    );
    expect(!failed.ok && failed.error.code).toBe('UNEXPECTED');
  });

  it('counts no-match probes toward the hourly limit and sends them nothing', async () => {
    for (const probe of ['nobody@example.com', '9000000001']) {
      const noMatch = await module.useCases.startLinkVerification.execute(
        { contact: probe },
        shopper,
      );
      expect(!noMatch.ok && noMatch.error.code).toBe('LINK_NO_MATCH');
    }
    expect(module.fakes.sender.sent).toEqual([]);
    await start('9876543210');
    const fourth = await module.useCases.startLinkVerification.execute(
      { contact: '9876543210' },
      shopper,
    );
    expect(!fourth.ok && fourth.error.code).toBe('LINK_RATE_LIMITED');
  });

  it('caps the code lifetime and attempts whatever the configuration asks for', async () => {
    const generous = createInMemoryCustomers({
      clock: harness.clock,
      ids: new SequentialIdGenerator(),
      random: harness.random,
      config: { otpTtlSeconds: 24 * 60 * 60, maxOtpAttempts: 1000 },
    });
    unwrapOrThrow(
      await generous.useCases.createCustomer.execute(
        { displayName: 'Ravi', phone: '9876543210' },
        business(ORG_A, WELL_KNOWN.ownerA),
      ),
    );
    const started = unwrapOrThrow(
      await generous.useCases.startLinkVerification.execute({ contact: '9876543210' }, shopper),
    );
    expect(new Date(started.expiresAt).getTime() - harness.clock.now().getTime()).toBe(
      10 * 60 * 1000,
    );
    expect(started.maxAttempts).toBe(5);
    expect(generous.fakes.sender.sent[0]?.message.expiresAt).toEqual(new Date(started.expiresAt));
  });
});

describe('ConfirmLinkVerification', () => {
  it('links every business that recorded the verified contact and emits CustomerLinked per row', async () => {
    const started = await start('9876543210');
    const otp = module.fakes.sender.lastOtp() ?? '';
    const format = await module.useCases.confirmLinkVerification.execute(
      { verificationId: started.id, otp: '12' },
      shopper,
    );
    expect(!format.ok && format.error.code).toBe('LINK_OTP_INVALID');
    const wrongOtp = otp === '000000' ? '000001' : '000000';
    const wrong = await module.useCases.confirmLinkVerification.execute(
      { verificationId: started.id, otp: wrongOtp },
      shopper,
    );
    expect(!wrong.ok && wrong.error.code).toBe('LINK_OTP_INVALID');
    expect(!wrong.ok && wrong.error.details.attemptsRemaining).toBe(4);
    const confirmed = await module.useCases.confirmLinkVerification.execute(
      { verificationId: started.id, otp },
      shopper,
    );
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.value.linked.map((l) => l.organizationId).sort()).toEqual(
      [ORG_A, ORG_B].sort(),
    );
    const events = harness.bus.ofName('CustomerLinked');
    expect(events).toHaveLength(2);
    expect(
      events.every(
        (e) =>
          e.payload.userId === SHOPPER &&
          e.payload.via === 'phone_otp' &&
          e.correlationId === 'corr-link',
      ),
    ).toBe(true);
    const businesses = unwrapOrThrow(
      await module.useCases.listMyLinkedBusinesses.execute({}, shopper),
    );
    expect(businesses.map((b) => b.organizationSlug).sort()).toEqual(['cafe-b', 'kirana-a']);
    expect(businesses.every((b) => b.linkedAt === harness.clock.now().toISOString())).toBe(true);
    const again = await module.useCases.confirmLinkVerification.execute(
      { verificationId: started.id, otp },
      shopper,
    );
    expect(!again.ok && again.error.code).toBe('LINK_ALREADY_VERIFIED');
    const dashboard = unwrapOrThrow(
      await module.queries.listCustomers.execute(
        { linked: true },
        business(ORG_A, WELL_KNOWN.ownerA),
      ),
    );
    expect(dashboard.items.map((c) => c.userId)).toEqual([SHOPPER]);
  });

  it('refuses expired codes and unknown verifications', async () => {
    const started = await start('ravi@example.com');
    const otp = module.fakes.sender.lastOtp() ?? '';
    harness.clock.advance(10 * 60 * 1000);
    const expired = await module.useCases.confirmLinkVerification.execute(
      { verificationId: started.id, otp },
      shopper,
    );
    expect(!expired.ok && expired.error.code).toBe('LINK_OTP_EXPIRED');
    const unknown = await module.useCases.confirmLinkVerification.execute(
      { verificationId: WELL_KNOWN.customer1, otp },
      shopper,
    );
    expect(!unknown.ok && unknown.error.code).toBe('LINK_VERIFICATION_NOT_FOUND');
    expect(
      unwrapOrThrow(await module.useCases.listMyLinkedBusinesses.execute({}, shopper)),
    ).toEqual([]);
  });
});

describe('LinkByInvoiceQr', () => {
  it('starts a verification for the recorded contact, then links on confirmation', async () => {
    const customers = unwrapOrThrow(
      await module.queries.listCustomers.execute({}, business(ORG_A, WELL_KNOWN.ownerA)),
    );
    const customerId = customers.items[0]?.id ?? '';
    const first = unwrapOrThrow(
      await module.useCases.linkByInvoiceQr.execute({ customerId }, shopper),
    );
    expect(first).toMatchObject({
      status: 'verification_required',
      organizationId: ORG_A,
      customerId,
    });
    expect(first.verification?.contactMasked).toBe('+91 98XXX XX210');
    expect(module.fakes.sender.sent[0]?.message.contact.value).toBe('+919876543210');
    const otp = module.fakes.sender.lastOtp() ?? '';
    unwrapOrThrow(
      await module.useCases.confirmLinkVerification.execute(
        { verificationId: first.verification?.id ?? '', otp },
        shopper,
      ),
    );
    const second = unwrapOrThrow(
      await module.useCases.linkByInvoiceQr.execute({ customerId }, shopper),
    );
    expect(second).toEqual({
      status: 'already_linked',
      organizationId: ORG_A,
      customerId,
      verification: null,
    });
    // A new business recording the already-verified phone links instantly from its QR.
    const fresh = await recordCustomer(business(ORG_C, OWNER_C), 'Ravi again', {
      phone: '9876543210',
    });
    harness.bus.clear();
    const third = unwrapOrThrow(
      await module.useCases.linkByInvoiceQr.execute({ customerId: fresh }, shopper),
    );
    expect(third).toEqual({
      status: 'linked',
      organizationId: ORG_C,
      customerId: fresh,
      verification: null,
    });
    expect(harness.bus.ofName('CustomerLinked').map((e) => e.payload.via)).toEqual(['invoice_qr']);
    const other = createActorContext({
      actorId: WELL_KNOWN.ownerB,
      permissions: [],
      clock: harness.clock,
      logger: harness.logger,
    });
    const taken = await module.useCases.linkByInvoiceQr.execute({ customerId: fresh }, other);
    expect(!taken.ok && taken.error.code).toBe('CUSTOMER_ALREADY_LINKED');
    const walkin = await recordCustomer(business(ORG_B, WELL_KNOWN.ownerB), 'Walk-in', {});
    const noContact = await module.useCases.linkByInvoiceQr.execute(
      { customerId: walkin },
      shopper,
    );
    expect(!noContact.ok && noContact.error.code).toBe('LINK_CONTACT_MISSING');
  });
});
