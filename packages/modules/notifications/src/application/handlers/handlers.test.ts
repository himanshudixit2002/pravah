import {
  AnnouncementPublished,
  ClaimApproved,
  ClaimRejected,
  ClaimSubmitted,
  DrawCompleted,
  DrawScheduled,
  InvoiceIssued,
  InvoiceOverdue,
  InvoicePaymentRecorded,
  MemberInvited,
  NewLoginDetected,
  OrderStatusChanged,
  PlanLimitReached,
  StockLow,
  VoucherExpired,
  VoucherIssued,
  VoucherRedeemed,
  VoucherRevoked,
  WinnerAnnounced,
  type EventEnvelope,
} from '@pravah/events';
import { SequentialIdGenerator, asId, type UserId } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Notification } from '../../domain/notification';
import {
  createInMemoryNotifications,
  type InMemoryNotifications,
} from '../../infrastructure/factories';
import { defaultPreference } from '../../domain/preferences';

const ORG = WELL_KNOWN.organizationA;
const CUSTOMER = WELL_KNOWN.customer1;
const customerUser = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000aa');
const owner = WELL_KNOWN.ownerA;
const cashier = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000002');
const follower = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001');
const ID = '22222222-2222-4222-8222-222222222222';
const ID2 = '33333333-3333-4333-8333-333333333333';
const INR = (amount: string) => ({ amount, currency: 'INR' });
const START = '2026-04-01T09:00:00.000Z';

describe('event handlers', () => {
  let harness = createTestHarness({ now: START });
  let module: InMemoryNotifications;
  let ids = new SequentialIdGenerator();

  const meta = () => ({
    id: ids.next(),
    occurredAt: harness.clock.now(),
    organizationId: ORG,
    correlationId: 'corr-evt',
  });

  async function inboxOf(userId: UserId): Promise<readonly Notification[]> {
    const page = await module.fakes.store.listInbox(
      userId,
      { limit: 50 },
      new Date('2030-01-01T00:00:00.000Z'),
    );
    return page.ok ? page.value.items : [];
  }

  beforeEach(() => {
    harness = createTestHarness({ now: START });
    ids = new SequentialIdGenerator();
    module = createInMemoryNotifications({
      clock: harness.clock,
      ids,
      logger: harness.logger,
      publisher: harness.bus,
    });
    harness.subscribe(module.handlers);
    module.fakes.organizations.set({ id: ORG, name: 'Chai Point', timezone: 'Asia/Kolkata' });
    module.fakes.customers.link(CUSTOMER, customerUser);
    module.fakes.members.add(ORG, { userId: owner, permissions: ['*'] });
    module.fakes.members.add(ORG, {
      userId: cashier,
      permissions: ['pos.use', 'inventory.view', 'invoice.view'],
    });
    module.fakes.followers.follow(ORG, follower);
  });

  async function publish(event: EventEnvelope) {
    await harness.bus.publish([event]);
    const report = harness.bus.reports.at(-1);
    expect(report?.allSucceeded, JSON.stringify(report)).toBe(true);
    return report;
  }

  it('registers one uniquely named handler per consumed event', () => {
    const names = module.handlers.map((h) => h.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.startsWith('notifications.'))).toBe(true);
    expect(module.handlers.map((h) => h.event).sort()).toEqual(
      [
        'OrderStatusChanged',
        'ClaimSubmitted',
        'ClaimApproved',
        'ClaimRejected',
        'VoucherIssued',
        'VoucherExpired',
        'VoucherRedeemed',
        'VoucherRevoked',
        'DrawScheduled',
        'DrawCompleted',
        'WinnerAnnounced',
        'StockLow',
        'InvoiceOverdue',
        'InvoicePaymentRecorded',
        'PlanLimitReached',
        'NewLoginDetected',
        'AnnouncementPublished',
        'InvoiceIssued',
        'MemberInvited',
      ].sort(),
    );
  });

  it('OrderStatusChanged notifies the linked customer, skips walk-ins, dedupes per status', async () => {
    const payload = {
      organizationId: ORG,
      orderId: ID,
      customerId: CUSTOMER,
      fromStatus: 'packed' as const,
      toStatus: 'shipped' as const,
      at: START,
      note: null,
      trackingNumber: 'T1',
      trackingUrl: 'https://track.example/T1',
      invoiceId: null,
    };
    await publish(OrderStatusChanged.create(payload, meta()));
    await publish(OrderStatusChanged.create(payload, meta()));
    await publish(
      OrderStatusChanged.create(
        { ...payload, customerId: '99999999-9999-4999-8999-999999999999' },
        meta(),
      ),
    );
    const inbox = await inboxOf(customerUser);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({
      templateKey: 'order.status_changed',
      dedupeKey: `order.status:${ID}:shipped`,
      organizationId: ORG,
    });
    expect(inbox[0]?.body).toContain('https://track.example/T1');
    expect(module.fakes.store.notifications.size).toBe(1);
  });

  it('ClaimSubmitted goes to members who can review claims', async () => {
    await publish(
      ClaimSubmitted.create(
        {
          organizationId: ORG,
          claimId: ID,
          customerId: CUSTOMER,
          campaignId: null,
          method: 'invoice_qr',
          invoiceId: null,
          riskScore: 80,
          requiresReview: true,
          submittedAt: START,
        },
        meta(),
      ),
    );
    expect(await inboxOf(owner)).toHaveLength(1);
    expect(await inboxOf(cashier)).toHaveLength(0);
    expect((await inboxOf(owner))[0]).toMatchObject({
      templateKey: 'claim.submitted',
      deepLink: `/business/${ORG}/claims/${ID}`,
    });
  });

  it('ClaimApproved and ClaimRejected go to the customer with the reason', async () => {
    await publish(
      ClaimApproved.create(
        {
          organizationId: ORG,
          claimId: ID,
          customerId: CUSTOMER,
          campaignId: null,
          invoiceId: null,
          approvedBy: owner,
          approvedAt: START,
        },
        meta(),
      ),
    );
    await publish(
      ClaimRejected.create(
        {
          organizationId: ORG,
          claimId: ID2,
          customerId: CUSTOMER,
          campaignId: null,
          reason: 'Duplicate invoice',
          rejectedBy: owner,
          rejectedAt: START,
        },
        meta(),
      ),
    );
    const inbox = await inboxOf(customerUser);
    expect(inbox.map((n) => n.templateKey).sort()).toEqual(['claim.approved', 'claim.rejected']);
    expect(inbox.find((n) => n.templateKey === 'claim.rejected')?.body).toContain(
      'Duplicate invoice',
    );
  });

  it('VoucherIssued notifies now and schedules an expiry nudge that redemption cancels', async () => {
    await publish(
      VoucherIssued.create(
        {
          organizationId: ORG,
          voucherId: ID,
          campaignId: ID2,
          customerId: CUSTOMER,
          tierKey: null,
          value: INR('50000'),
          giftId: null,
          expiresAt: '2026-04-10T00:00:00.000Z',
          sourceInvoiceId: null,
        },
        meta(),
      ),
    );
    const inbox = await inboxOf(customerUser);
    expect(inbox.map((n) => [n.templateKey, n.scheduledFor?.toISOString() ?? null])).toEqual([
      ['voucher.expiring', '2026-04-08T00:00:00.000Z'],
      ['voucher.issued', null],
    ]);
    expect(inbox[1]?.body).toContain('₹500');
    await publish(
      VoucherRedeemed.create(
        {
          organizationId: ORG,
          voucherId: ID,
          campaignId: ID2,
          customerId: CUSTOMER,
          branchId: null,
          invoiceId: null,
          value: INR('50000'),
          accountingTreatment: 'discount_allowed',
          redeemedAt: START,
        },
        meta(),
      ),
    );
    expect((await inboxOf(customerUser)).map((n) => n.templateKey)).toEqual(['voucher.issued']);
    // A voucher expiring within two days gets no separate nudge.
    await publish(
      VoucherIssued.create(
        {
          organizationId: ORG,
          voucherId: ID2,
          campaignId: ID2,
          customerId: CUSTOMER,
          tierKey: null,
          value: null,
          giftId: null,
          expiresAt: '2026-04-02T00:00:00.000Z',
          sourceInvoiceId: null,
        },
        meta(),
      ),
    );
    expect((await inboxOf(customerUser)).map((n) => n.templateKey)).toEqual([
      'voucher.issued',
      'voucher.issued',
    ]);
  });

  it('VoucherRevoked cancels the nudge and VoucherExpired writes an inbox-only entry', async () => {
    await publish(
      VoucherIssued.create(
        {
          organizationId: ORG,
          voucherId: ID,
          campaignId: ID2,
          customerId: CUSTOMER,
          tierKey: null,
          value: null,
          giftId: null,
          expiresAt: '2026-04-10T00:00:00.000Z',
          sourceInvoiceId: null,
        },
        meta(),
      ),
    );
    await publish(
      VoucherRevoked.create(
        {
          organizationId: ORG,
          voucherId: ID,
          campaignId: ID2,
          customerId: CUSTOMER,
          reason: 'fraud',
          sourceInvoiceId: null,
        },
        meta(),
      ),
    );
    expect((await inboxOf(customerUser)).map((n) => n.templateKey)).toEqual(['voucher.issued']);
    module.fakes.push.sent.length = 0;
    await publish(
      VoucherExpired.create(
        {
          organizationId: ORG,
          voucherId: ID,
          campaignId: ID2,
          customerId: CUSTOMER,
          expiredAt: START,
        },
        meta(),
      ),
    );
    const expired = (await inboxOf(customerUser)).find((n) => n.templateKey === 'voucher.expired');
    expect(expired).toBeDefined();
    expect(module.fakes.push.sent).toHaveLength(0);
    const deliveries = await module.fakes.store.findByNotification(
      expired?.id ?? asId<'NotificationId'>(''),
    );
    expect(deliveries.ok && deliveries.value.map((d) => d.channel)).toEqual(['in_app']);
  });

  it('DrawScheduled schedules reminders, DrawCompleted tells participants, WinnerAnnounced tells the winner', async () => {
    module.fakes.participants.add(ID, customerUser);
    module.fakes.participants.add(ID, follower);
    await publish(
      DrawScheduled.create(
        {
          organizationId: ORG,
          drawId: ID,
          campaignId: ID2,
          scheduledAt: '2026-04-02T12:00:00.000Z',
          seedCommitmentHash: 'h',
          entryListHash: null,
        },
        meta(),
      ),
    );
    expect(
      (await inboxOf(customerUser)).map((n) => [n.templateKey, n.scheduledFor?.toISOString()]),
    ).toEqual([['draw.reminder', '2026-04-02T11:00:00.000Z']]);
    expect(await inboxOf(follower)).toHaveLength(1);
    await publish(
      DrawCompleted.create(
        {
          organizationId: ORG,
          drawId: ID,
          campaignId: ID2,
          completedAt: START,
          entryCount: 2,
          verificationPath: '/v',
          winners: [
            {
              winnerId: ID2,
              entryId: ID,
              customerId: CUSTOMER,
              prizeTierId: ID,
              prizeId: null,
              rank: 1,
              isAlternate: false,
            },
          ],
        },
        meta(),
      ),
    );
    expect((await inboxOf(follower)).map((n) => n.templateKey)).toEqual([
      'draw.reminder',
      'draw.completed',
    ]);
    await publish(
      WinnerAnnounced.create(
        {
          organizationId: ORG,
          drawId: ID,
          winnerId: ID2,
          customerId: CUSTOMER,
          prizeId: null,
          prizeName: 'Gold coin',
          claimDeadline: '2026-04-05T00:00:00.000Z',
        },
        meta(),
      ),
    );
    const winner = await inboxOf(customerUser);
    expect(winner.map((n) => [n.templateKey, n.scheduledFor?.toISOString() ?? null])).toEqual([
      ['prize.claim_reminder', '2026-04-04T00:00:00.000Z'],
      ['draw.reminder', '2026-04-02T11:00:00.000Z'],
      ['winner.announced', null],
      ['draw.completed', null],
    ]);
    expect(winner.find((n) => n.templateKey === 'winner.announced')?.title).toBe(
      'You won Gold coin!',
    );
    await publish(
      WinnerAnnounced.create(
        {
          organizationId: ORG,
          drawId: ID,
          winnerId: ID,
          customerId: CUSTOMER,
          prizeId: null,
          prizeName: 'Mug',
          claimDeadline: null,
        },
        meta(),
      ),
    );
    expect(
      (await inboxOf(customerUser)).filter((n) => n.templateKey === 'prize.claim_reminder'),
    ).toHaveLength(1);
  });

  it('StockLow, InvoiceOverdue and InvoicePaymentRecorded reach the right members', async () => {
    await publish(
      StockLow.create(
        {
          organizationId: ORG,
          locationId: ID,
          productId: ID2,
          variantId: null,
          quantityOnHand: { scaled: '2000', unit: 'pcs' },
          reorderLevel: { scaled: '5000', unit: 'pcs' },
        },
        meta(),
      ),
    );
    await publish(
      InvoiceOverdue.create(
        {
          organizationId: ORG,
          invoiceId: ID,
          customerId: null,
          dueAt: '2026-03-01T00:00:00.000Z',
          outstanding: INR('120000'),
        },
        meta(),
      ),
    );
    await publish(
      InvoicePaymentRecorded.create(
        {
          organizationId: ORG,
          invoiceId: ID,
          paymentId: ID2,
          customerId: null,
          amount: INR('50000'),
          method: 'upi',
          bankAccountId: null,
          remaining: INR('0'),
          at: START,
        },
        meta(),
      ),
    );
    for (const userId of [owner, cashier]) {
      const inbox = await inboxOf(userId);
      expect(inbox.map((n) => n.templateKey).sort()).toEqual([
        'invoice.overdue',
        'payment.received',
        'stock.low',
      ]);
      expect(inbox.find((n) => n.templateKey === 'stock.low')).toMatchObject({
        dedupeKey: `stock.low:${ID}:${ID2}:base`,
        scheduledFor: new Date('2026-04-01T10:00:00.000Z'),
      });
      expect(inbox.find((n) => n.templateKey === 'invoice.overdue')?.body).toContain('₹1,200');
      expect(inbox.find((n) => n.templateKey === 'payment.received')?.body).toContain('fully paid');
    }
  });

  it('PlanLimitReached reaches billing managers only', async () => {
    await publish(
      PlanLimitReached.create(
        { organizationId: ORG, limitKey: 'products', limit: 100, used: 100 },
        meta(),
      ),
    );
    expect(await inboxOf(owner)).toHaveLength(1);
    expect(await inboxOf(cashier)).toHaveLength(0);
    expect((await inboxOf(owner))[0]).toMatchObject({
      templateKey: 'plan.limit_reached',
      deepLink: `/business/${ORG}/settings/billing`,
    });
  });

  it('NewLoginDetected alerts the user with high priority', async () => {
    await publish(
      NewLoginDetected.create(
        { userId: owner, sessionId: 's1', deviceLabel: 'Pixel 9', ipAddress: '1.2.3.4', at: START },
        { ...meta(), organizationId: null },
      ),
    );
    const inbox = await inboxOf(owner);
    expect(inbox[0]).toMatchObject({
      templateKey: 'login.new_device',
      category: 'security',
      dedupeKey: `login.new_device:${owner}:s1`,
      organizationId: null,
    });
    expect(inbox[0]?.body).toContain('Pixel 9');
  });

  it('AnnouncementPublished fans out to followers or a segment', async () => {
    module.fakes.segments.set(ORG, ID2, [cashier]);
    await publish(
      AnnouncementPublished.create(
        {
          organizationId: ORG,
          announcementId: ID,
          title: 'Diwali offer',
          publishedAt: START,
          audience: 'followers',
          segmentId: null,
        },
        meta(),
      ),
    );
    expect((await inboxOf(follower))[0]).toMatchObject({
      templateKey: 'announcement.published',
      body: 'Diwali offer',
      title: 'New from Chai Point',
    });
    expect(await inboxOf(cashier)).toHaveLength(0);
    await publish(
      AnnouncementPublished.create(
        {
          organizationId: ORG,
          announcementId: ID2,
          title: 'Segment only',
          publishedAt: START,
          audience: 'segment',
          segmentId: ID2,
        },
        meta(),
      ),
    );
    expect((await inboxOf(cashier)).map((n) => n.body)).toEqual(['Segment only']);
    expect(await inboxOf(follower)).toHaveLength(1);
  });

  it('InvoiceIssued notifies a linked customer and ignores anonymous invoices', async () => {
    const invoice = {
      organizationId: ORG,
      branchId: null,
      invoiceId: ID,
      invoiceNumber: 'INV/2026-27/0007',
      customerId: CUSTOMER,
      issuedAt: START,
      dueAt: null,
      placeOfSupplyStateCode: null,
      reverseCharge: false,
      currency: 'INR',
      subtotal: INR('100000'),
      discountTotal: INR('0'),
      taxTotal: INR('18000'),
      roundOff: INR('0'),
      grandTotal: INR('118000'),
      taxBreakup: [],
      lines: [],
      fingerprint: 'fp',
    };
    await publish(InvoiceIssued.create(invoice, meta()));
    await publish(InvoiceIssued.create({ ...invoice, invoiceId: ID2, customerId: null }, meta()));
    const inbox = await inboxOf(customerUser);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ templateKey: 'invoice.issued', deepLink: `/purchases/${ID}` });
    expect(inbox[0]?.title).toContain('INV/2026-27/0007');
    expect(inbox[0]?.body).toContain('₹1,180');
  });

  it('is idempotent per event id and reports handler failures without throwing', async () => {
    const event = PlanLimitReached.create(
      { organizationId: ORG, limitKey: 'staff', limit: 3, used: 3 },
      meta(),
    );
    await publish(event);
    await harness.bus.publish([event]);
    expect(harness.bus.reports.at(-1)?.outcomes[0]?.status).toBe('skipped_duplicate');
    expect(await inboxOf(owner)).toHaveLength(1);

    module.fakes.members.findUserIdsWithPermission = () => Promise.reject(new Error('db down'));
    await harness.bus.publish([
      PlanLimitReached.create(
        { organizationId: ORG, limitKey: 'products', limit: 1, used: 1 },
        meta(),
      ),
    ]);
    const report = harness.bus.reports.at(-1);
    expect(report?.allSucceeded).toBe(false);
    expect(report?.outcomes[0]).toMatchObject({ status: 'failed', errorMessage: 'db down' });
  });

  it('MemberInvited reaches an existing account through the inbox and strangers by email/SMS', async () => {
    module.fakes.contacts.set({ userId: cashier, email: 'cashier@example.com', locale: 'hi-IN' });
    await module.fakes.preferences.upsert([{ ...defaultPreference(cashier, 'team'), email: true }]);
    const invite = {
      organizationId: ORG,
      inviteId: ID,
      email: 'Cashier@example.com',
      phone: null,
      roleKey: 'store_manager',
      branchIds: null,
      invitedBy: owner,
      expiresAt: '2026-04-08T00:00:00.000Z',
      token: 'tok-123',
    };
    await publish(MemberInvited.create(invite, meta()));
    const inbox = await inboxOf(cashier);
    expect(inbox[0]).toMatchObject({ templateKey: 'member.invited', deepLink: '/invite/tok-123' });
    expect(inbox[0]?.body).toContain('Store manager');
    expect(module.fakes.email.sent).toHaveLength(1);
    expect(module.fakes.email.sent[0]?.to).toBe('cashier@example.com');
    const deliveries = await module.fakes.store.findByNotification(
      inbox[0]?.id ?? asId<'NotificationId'>(''),
    );
    expect(deliveries.ok && deliveries.value.map((d) => d.channel)).toEqual(['in_app', 'email']);

    await publish(
      MemberInvited.create(
        {
          ...invite,
          inviteId: ID2,
          email: 'new.person@example.com',
          phone: '+919876543210',
          token: 'tok-456',
        },
        meta(),
      ),
    );
    expect(module.fakes.store.notifications.size).toBe(1);
    expect(module.fakes.email.sent).toHaveLength(2);
    expect(module.fakes.email.sent[1]).toMatchObject({
      to: 'new.person@example.com',
      deepLink: '/invite/tok-456',
    });
    expect(module.fakes.email.sent[1]?.text).toContain('/invite/tok-456');
    // The template lists no SMS channel, so a phone alone reaches nobody but never fails the event.
    await publish(
      MemberInvited.create(
        { ...invite, inviteId: ID, email: null, phone: '+919876543210', token: 'tok-789' },
        meta(),
      ),
    );
    expect(module.fakes.sms.sent).toHaveLength(0);
    expect(
      harness.logger.records.some((r) => r.message === 'notifyContact had no reachable channel'),
    ).toBe(true);
  });
});
