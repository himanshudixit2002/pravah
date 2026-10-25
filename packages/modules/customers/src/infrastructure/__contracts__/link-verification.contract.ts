import { unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type Contact } from '../../domain/contact';
import {
  ORG_A,
  ORG_B,
  USER_1,
  USER_2,
  buildVerification,
  insertCustomer,
  linkViaOtp,
  startVerification,
  type CustomersAdapterBundle,
} from './bundle';

const PHONE: Contact = { type: 'phone', value: '+919876543210' };
const EMAIL: Contact = { type: 'email', value: 'ravi@example.com' };

/**
 * Nothing links on an unverified match: a code must be confirmed, attempts and expiry are enforced,
 * and a confirmed contact links every business's record of it at once.
 */
export const linkVerificationContract: ContractSuite<CustomersAdapterBundle> = (factory) => {
  it('starts verifications, hides the hash, and rate-limits starts per user', async () => {
    const b = await factory();
    await insertCustomer(b, ORG_A, 'Ravi', { phone: PHONE.value });
    const v = await startVerification(b, USER_2, PHONE, '123456');
    const view = unwrapOrThrow(await b.links.findById(v.id));
    expect(view).toEqual({
      id: v.id,
      userId: USER_2,
      contactType: 'phone',
      contactMasked: '+91 98XXX XX210',
      expiresAt: v.expiresAt,
      attempts: 0,
      maxAttempts: 5,
      verifiedAt: null,
      createdAt: v.createdAt,
    });
    expect(view).not.toHaveProperty('otpHash');
    expect(unwrapOrThrow(await b.links.findById(b.ids.next()))).toBeNull();
    await startVerification(b, USER_2, PHONE, '123456');
    // A contact no business recorded is refused, the probe counts toward the hourly limit, and its row
    // can never be confirmed (it is stored exhausted).
    const probe = await buildVerification(b, USER_2, EMAIL, '123456');
    const noMatch = await b.links.start(probe);
    expect(!noMatch.ok && noMatch.error.code).toBe('LINK_NO_MATCH');
    const probed = unwrapOrThrow(await b.links.findById(probe.id));
    expect(probed?.attempts).toBe(probed?.maxAttempts);
    const fourth = await b.links.start({ ...v, id: b.ids.next<'LinkVerificationId'>() });
    expect(!fourth.ok && fourth.error.code).toBe('LINK_RATE_LIMITED');
    // Another user is not affected; an hour later the window has moved on.
    await startVerification(b, USER_1, PHONE, '123456');
    b.clock.advance(61 * 60 * 1000);
    b.actAs(USER_2);
    expect(
      (
        await b.links.start({
          ...v,
          id: b.ids.next<'LinkVerificationId'>(),
          createdAt: b.clock.now(),
        })
      ).ok,
    ).toBe(true);
  });

  it('caps expiry and attempts, and never confirms a no-match probe', async () => {
    const b = await factory();
    await insertCustomer(b, ORG_A, 'Ravi', { phone: PHONE.value });
    const generous = await startVerification(b, USER_2, PHONE, '123456', {
      ttlSeconds: 24 * 60 * 60,
      maxAttempts: 1_000,
    });
    const stored = unwrapOrThrow(await b.links.findById(generous.id));
    expect(stored?.expiresAt).toEqual(new Date(b.clock.now().getTime() + 10 * 60 * 1000));
    expect(stored?.maxAttempts).toBe(5);
    const probe = await buildVerification(b, USER_2, EMAIL, '123456');
    expect((await b.links.start(probe)).ok).toBe(false);
    const confirmed = unwrapOrThrow(
      await b.links.confirm(probe.id, USER_2, '123456', { actorId: USER_2 }),
    );
    expect(confirmed).toMatchObject({ status: 'rejected', code: 'LINK_OTP_MAX_ATTEMPTS' });
    expect(unwrapOrThrow(await b.links.listVerifiedContacts(USER_2))).toEqual([]);
  });

  it('rejects wrong codes while counting attempts, then expiry and exhaustion', async () => {
    const b = await factory();
    await insertCustomer(b, ORG_A, 'Ravi', { phone: PHONE.value });
    const v = await startVerification(b, USER_2, PHONE, '123456', { maxAttempts: 2 });
    const meta = { actorId: USER_2 };
    const wrong = unwrapOrThrow(await b.links.confirm(v.id, USER_2, '000000', meta));
    expect(wrong).toEqual({ status: 'rejected', code: 'LINK_OTP_INVALID', attemptsRemaining: 1 });
    expect(unwrapOrThrow(await b.links.findById(v.id))?.attempts).toBe(1);
    const exhausted = unwrapOrThrow(await b.links.confirm(v.id, USER_2, '111111', meta));
    expect(exhausted).toEqual({
      status: 'rejected',
      code: 'LINK_OTP_MAX_ATTEMPTS',
      attemptsRemaining: 0,
    });
    const afterwards = unwrapOrThrow(await b.links.confirm(v.id, USER_2, '123456', meta));
    expect(afterwards).toMatchObject({ status: 'rejected', code: 'LINK_OTP_MAX_ATTEMPTS' });
    expect(unwrapOrThrow(await b.customers.findByContacts(ORG_A, [PHONE]))[0]?.userId).toBeNull();
    expect(b.bus.ofName('CustomerLinked')).toEqual([]);

    const fresh = await startVerification(b, USER_2, PHONE, '654321', { ttlSeconds: 60 });
    b.clock.advance(61_000);
    const expired = unwrapOrThrow(await b.links.confirm(fresh.id, USER_2, '654321', meta));
    expect(expired).toMatchObject({ status: 'rejected', code: 'LINK_OTP_EXPIRED' });
    // Someone else's verification does not exist from this user's point of view.
    b.actAs(USER_1);
    const foreign = await b.links.confirm(fresh.id, USER_1, '654321', { actorId: USER_1 });
    expect(!foreign.ok && foreign.error.code).toBe('LINK_VERIFICATION_NOT_FOUND');
  });

  it('links every organization that recorded the verified contact, once', async () => {
    const b = await factory();
    b.registerOrganization(ORG_A, 'kirana-a', 'Kirana A');
    b.registerOrganization(ORG_B, 'cafe-b', 'Cafe B');
    const inA = await insertCustomer(b, ORG_A, 'Ravi', { phone: PHONE.value });
    const inB = await insertCustomer(b, ORG_B, 'R. Kumar', {
      phone: PHONE.value,
      email: EMAIL.value,
    });
    const other = await insertCustomer(b, ORG_A, 'Someone else', { phone: '+919876543299' });
    const taken = await insertCustomer(b, ORG_B, 'Taken', { email: 'taken@example.com' });
    await linkViaOtp(b, USER_1, { type: 'email', value: 'taken@example.com' });
    expect(unwrapOrThrow(await b.customers.findById(ORG_B, taken.id))?.userId).toBe(USER_1);
    b.bus.clear();
    const v = await startVerification(b, USER_2, PHONE, '123456');
    const linked = unwrapOrThrow(
      await b.links.confirm(v.id, USER_2, '123456', {
        actorId: USER_2,
        correlationId: 'corr-link',
      }),
    );
    expect(linked.status).toBe('linked');
    expect(linked.status === 'linked' && linked.linked).toEqual(
      expect.arrayContaining([
        { organizationId: ORG_A, customerId: inA.id },
        { organizationId: ORG_B, customerId: inB.id },
      ]),
    );
    expect(linked.status === 'linked' && linked.linked).toHaveLength(2);
    const events = b.bus.ofName('CustomerLinked');
    expect(events.map((e) => e.payload.customerId).sort()).toEqual([inA.id, inB.id].sort());
    expect(
      events.every(
        (e) =>
          e.payload.userId === USER_2 &&
          e.payload.via === 'phone_otp' &&
          e.correlationId === 'corr-link',
      ),
    ).toBe(true);
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, inA.id))?.snapshot()).toMatchObject({
      userId: USER_2,
      linkedAt: b.clock.now(),
      version: 2,
    });
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, other.id))?.userId).toBeNull();
    expect(unwrapOrThrow(await b.links.listVerifiedContacts(USER_2))).toEqual([PHONE]);
    expect(unwrapOrThrow(await b.links.listVerifiedContacts(USER_1))).toEqual([
      { type: 'email', value: 'taken@example.com' },
    ]);
    const businesses = unwrapOrThrow(await b.links.listLinkedBusinesses(USER_2));
    expect(businesses.map((x) => [x.organizationSlug, x.organizationName, x.customerId])).toEqual(
      expect.arrayContaining([
        ['kirana-a', 'Kirana A', inA.id],
        ['cafe-b', 'Cafe B', inB.id],
      ]),
    );
    expect(businesses).toHaveLength(2);
    expect(businesses.every((x) => x.linkedAt.getTime() === b.clock.now().getTime())).toBe(true);
    const confirmedTwice = unwrapOrThrow(
      await b.links.confirm(v.id, USER_2, '123456', { actorId: USER_2 }),
    );
    expect(confirmedTwice).toMatchObject({ status: 'rejected', code: 'LINK_ALREADY_VERIFIED' });
    // A later verification of the same contact finds nothing new to link and raises no event.
    b.bus.clear();
    const again = await startVerification(b, USER_2, PHONE, '999999');
    const nothingNew = unwrapOrThrow(
      await b.links.confirm(again.id, USER_2, '999999', { actorId: USER_2 }),
    );
    expect(nothingNew).toEqual({ status: 'linked', linked: [] });
    expect(b.bus.ofName('CustomerLinked')).toEqual([]);
    expect(unwrapOrThrow(await b.links.listVerifiedContacts(USER_2))).toEqual([PHONE]);
  });

  it('links from an invoice QR only through a verified contact', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: PHONE.value, email: EMAIL.value });
    const walkin = await insertCustomer(b, ORG_A, 'Walk-in');
    const meta = { actorId: USER_2 };
    b.actAs(USER_2);
    const pending = unwrapOrThrow(await b.links.linkByQr(USER_2, ravi.id, 'invoice_qr', meta));
    expect(pending).toEqual({
      outcome: 'verification_required',
      ref: { organizationId: ORG_A, customerId: ravi.id },
      contact: PHONE,
    });
    expect(unwrapOrThrow(await b.customers.findById(ORG_A, ravi.id))?.userId).toBeNull();
    const noContact = await b.links.linkByQr(USER_2, walkin.id, 'invoice_qr', meta);
    expect(!noContact.ok && noContact.error.code).toBe('LINK_CONTACT_MISSING');
    const unknown = await b.links.linkByQr(USER_2, b.ids.next(), 'invoice_qr', meta);
    expect(!unknown.ok && unknown.error.code).toBe('CUSTOMER_NOT_FOUND');
    // Verify the email elsewhere, then the QR links straight away.
    const v = await startVerification(b, USER_2, EMAIL, '123456');
    unwrapOrThrow(await b.links.confirm(v.id, USER_2, '123456', meta));
    const fresh = await insertCustomer(b, ORG_B, 'Ravi at B', {
      email: EMAIL.value,
      phone: '+919876543299',
    });
    b.bus.clear();
    b.actAs(USER_2);
    const linked = unwrapOrThrow(await b.links.linkByQr(USER_2, fresh.id, 'invoice_qr', meta));
    expect(linked).toEqual({
      outcome: 'linked',
      ref: { organizationId: ORG_B, customerId: fresh.id },
    });
    expect(
      b.bus.ofName('CustomerLinked').map((e) => [e.payload.customerId, e.payload.via]),
    ).toEqual([[fresh.id, 'invoice_qr']]);
    const again = unwrapOrThrow(await b.links.linkByQr(USER_2, fresh.id, 'invoice_qr', meta));
    expect(again).toEqual({
      outcome: 'already_linked',
      ref: { organizationId: ORG_B, customerId: fresh.id },
    });
    b.actAs(USER_1);
    const someoneElse = await b.links.linkByQr(USER_1, fresh.id, 'invoice_qr', { actorId: USER_1 });
    expect(!someoneElse.ok && someoneElse.error.code).toBe('CUSTOMER_ALREADY_LINKED');
  });
};
