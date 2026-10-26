import { Money, unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { createAddress } from '../../domain/address';
import { planMerge } from '../../domain/merge';
import { Segment } from '../../domain/segment';
import {
  ORG_A,
  ORG_B,
  USER_1,
  USER_2,
  insertCustomer,
  linkViaOtp,
  type CustomersAdapterBundle,
} from './bundle';

const inr = (minor: number) => Money.of(minor, 'INR');

/** Balances per invoice, re-summed stats, idempotent facts, and the facts reader rewards consumes. */
export const statsRepositoryContract: ContractSuite<CustomersAdapterBundle> = (factory) => {
  it('tracks issue, payment, paid, void and credit notes per invoice', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const ref = { organizationId: ORG_A, customerId: ravi.id };
    expect(unwrapOrThrow(await b.stats.get(ORG_A, ravi.id))).toBeNull();
    const inv1 = b.ids.next<'InvoiceId'>();
    const inv2 = b.ids.next<'InvoiceId'>();
    const issued = unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        ...ref,
        invoiceId: inv1,
        grandTotal: inr(50_000),
        issuedAt: new Date('2026-03-01T00:00:00.000Z'),
      }),
    );
    expect(issued).toMatchObject({ customerId: ravi.id, organizationId: ORG_A, visitCount: 1 });
    expect(issued.lifetimeSpend.amount).toBe(50_000n);
    expect(issued.outstanding.amount).toBe(50_000n);
    expect(issued.firstPurchaseAt).toEqual(new Date('2026-03-01T00:00:00.000Z'));
    // Redelivery of the same issue event changes nothing.
    const again = unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        ...ref,
        invoiceId: inv1,
        grandTotal: inr(1),
        issuedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(again.visitCount).toBe(1);
    expect(again.lifetimeSpend.amount).toBe(50_000n);
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        ...ref,
        invoiceId: inv2,
        grandTotal: inr(30_000),
        issuedAt: new Date('2026-03-05T00:00:00.000Z'),
      }),
    );
    const paid1 = unwrapOrThrow(
      await b.stats.recordInvoicePayment({ ...ref, invoiceId: inv1, remaining: inr(20_000) }),
    );
    expect(paid1.outstanding.amount).toBe(50_000n);
    const paid2 = unwrapOrThrow(await b.stats.recordInvoicePaid({ ...ref, invoiceId: inv2 }));
    expect(paid2.outstanding.amount).toBe(20_000n);
    expect(paid2.lastPurchaseAt).toEqual(new Date('2026-03-05T00:00:00.000Z'));
    const credited = unwrapOrThrow(
      await b.stats.recordCreditNote({
        ...ref,
        invoiceId: inv1,
        creditNoteId: 'cn-1',
        total: inr(5_000),
      }),
    );
    expect(credited.lifetimeSpend.amount).toBe(75_000n);
    expect(credited.outstanding.amount).toBe(15_000n);
    const creditedAgain = unwrapOrThrow(
      await b.stats.recordCreditNote({
        ...ref,
        invoiceId: inv1,
        creditNoteId: 'cn-1',
        total: inr(5_000),
      }),
    );
    expect(creditedAgain.lifetimeSpend.amount).toBe(75_000n);
    const voided = unwrapOrThrow(await b.stats.recordInvoiceVoided({ ...ref, invoiceId: inv2 }));
    expect(voided.visitCount).toBe(1);
    expect(voided.lifetimeSpend.amount).toBe(45_000n);
    expect(voided.lastPurchaseAt).toEqual(new Date('2026-03-01T00:00:00.000Z'));
    // A fact about an invoice whose issue has not arrived yet is kept, but counts for nothing.
    const unknown = unwrapOrThrow(
      await b.stats.recordInvoicePaid({ ...ref, invoiceId: b.ids.next() }),
    );
    expect(unknown.visitCount).toBe(1);
    expect(unknown.outstanding.amount).toBe(15_000n);
    const many = unwrapOrThrow(await b.stats.getMany(ORG_A, [ravi.id, b.ids.next()]));
    expect(many.map((s) => s.customerId)).toEqual([ravi.id]);
    expect(unwrapOrThrow(await b.stats.getMany(ORG_B, [ravi.id]))).toEqual([]);
    expect(unwrapOrThrow(await b.stats.get(ORG_B, ravi.id))).toBeNull();
  });

  it('accepts facts in any order: whichever arrives first creates the balance (ADR-0004)', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const ref = { organizationId: ORG_A, customerId: ravi.id };
    const late = b.ids.next<'InvoiceId'>();
    const voidedFirst = b.ids.next<'InvoiceId'>();
    // A payment and a credit note retried ahead of their invoice's issue count for nothing yet.
    const early = unwrapOrThrow(
      await b.stats.recordInvoicePayment({ ...ref, invoiceId: late, remaining: inr(20_000) }),
    );
    expect(early.visitCount).toBe(0);
    expect(early.outstanding.amount).toBe(0n);
    unwrapOrThrow(
      await b.stats.recordCreditNote({
        ...ref,
        invoiceId: late,
        creditNoteId: 'cn-early',
        total: inr(5_000),
      }),
    );
    const issued = unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        ...ref,
        invoiceId: late,
        grandTotal: inr(50_000),
        issuedAt: new Date('2026-03-01T00:00:00.000Z'),
      }),
    );
    expect(issued.visitCount).toBe(1);
    expect(issued.lifetimeSpend.amount).toBe(45_000n);
    expect(issued.outstanding.amount).toBe(15_000n);
    // A void delivered before its issue keeps the invoice out for good.
    unwrapOrThrow(await b.stats.recordInvoiceVoided({ ...ref, invoiceId: voidedFirst }));
    const after = unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        ...ref,
        invoiceId: voidedFirst,
        grandTotal: inr(9_000),
        issuedAt: new Date('2026-03-09T00:00:00.000Z'),
      }),
    );
    expect(after.visitCount).toBe(1);
    expect(after.lifetimeSpend.amount).toBe(45_000n);
    expect(after.lastPurchaseAt).toEqual(new Date('2026-03-01T00:00:00.000Z'));
  });

  it('refuses facts about customers the organization lacks and invoices another one holds', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const inB = await insertCustomer(b, ORG_B, 'Ravi B', { phone: '9876543210' });
    const invoice = b.ids.next<'InvoiceId'>();
    const unknown = await b.stats.recordInvoicePaid({
      organizationId: ORG_A,
      customerId: b.ids.next(),
      invoiceId: invoice,
    });
    expect(!unknown.ok && unknown.error.code).toBe('CUSTOMER_NOT_FOUND');
    // B's customer, named in a fact about A, is not A's customer.
    const foreign = await b.stats.recordInvoicePaid({
      organizationId: ORG_A,
      customerId: inB.id,
      invoiceId: invoice,
    });
    expect(!foreign.ok && foreign.error.code).toBe('CUSTOMER_NOT_FOUND');
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: ravi.id,
        invoiceId: invoice,
        grandTotal: inr(1_000),
        issuedAt: b.clock.now(),
      }),
    );
    const hijack = await b.stats.recordInvoiceVoided({
      organizationId: ORG_B,
      customerId: inB.id,
      invoiceId: invoice,
    });
    expect(!hijack.ok && hijack.error.code).toBe('CONFLICT');
    expect(unwrapOrThrow(await b.stats.get(ORG_A, ravi.id))?.visitCount).toBe(1);
    expect(unwrapOrThrow(await b.stats.get(ORG_B, inB.id))).toBeNull();
  });

  it('lands facts about a merged customer on the survivor', async () => {
    const b = await factory();
    const survivor = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const loser = await insertCustomer(b, ORG_A, 'Ravi K', { email: 'ravi@example.com' });
    const invoice = b.ids.next<'InvoiceId'>();
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: loser.id,
        invoiceId: invoice,
        grandTotal: inr(10_000),
        issuedAt: b.clock.now(),
      }),
    );
    unwrapOrThrow(
      await b.customers.merge(unwrapOrThrow(planMerge(survivor.snapshot(), [loser.snapshot()])), {
        actorId: USER_1,
      }),
    );
    // The payment event still names the loser; the balance now belongs to the survivor.
    const stats = unwrapOrThrow(
      await b.stats.recordInvoicePaid({
        organizationId: ORG_A,
        customerId: loser.id,
        invoiceId: invoice,
      }),
    );
    expect(stats.customerId).toBe(survivor.id);
    expect(stats.outstanding.amount).toBe(0n);
    const late = unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: loser.id,
        invoiceId: b.ids.next(),
        grandTotal: inr(500),
        issuedAt: b.clock.now(),
      }),
    );
    expect(late.customerId).toBe(survivor.id);
    expect(late.visitCount).toBe(2);
    const facts = unwrapOrThrow(await b.facts.read(ORG_A, loser.id));
    expect(facts?.customerId).toBe(survivor.id);
  });

  it('reads the facts rewards asks for, including current segment membership', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', {
      phone: '9876543210',
      tags: ['vip'],
      birthday: '1990-05-14',
      isB2b: true,
    });
    await linkViaOtp(b, USER_2, { type: 'phone', value: '+919876543210' });
    unwrapOrThrow(
      await b.addresses.insert(
        unwrapOrThrow(
          createAddress({
            id: b.ids.next(),
            customerId: ravi.id,
            organizationId: ORG_A,
            actorId: USER_1,
            now: b.clock.now(),
            line1: 'x',
            city: 'Pune',
            isDefault: true,
          }),
        ),
      ),
    );
    unwrapOrThrow(
      await b.stats.recordInvoiceIssued({
        organizationId: ORG_A,
        customerId: ravi.id,
        invoiceId: b.ids.next(),
        grandTotal: inr(1_250_000),
        issuedAt: b.clock.now(),
      }),
    );
    const pune = unwrapOrThrow(
      Segment.create({
        id: b.ids.next(),
        organizationId: ORG_A,
        name: 'Pune VIPs',
        conditions: {
          all: [
            { fact: 'city', op: '=', value: 'pune' },
            { fact: 'tags', op: 'contains', value: 'vip' },
          ],
        },
        actorId: null,
        now: b.clock.now(),
      }),
    );
    const nobody = unwrapOrThrow(
      Segment.create({
        id: b.ids.next(),
        organizationId: ORG_A,
        name: 'Nobody',
        conditions: { any: [] },
        actorId: null,
        now: b.clock.now(),
      }),
    );
    unwrapOrThrow(await b.segments.insert(pune));
    unwrapOrThrow(await b.segments.insert(nobody));
    const facts = unwrapOrThrow(await b.facts.read(ORG_A, ravi.id));
    expect(facts).toMatchObject({
      organizationId: ORG_A,
      customerId: ravi.id,
      visitCount: 1,
      segmentIds: [pune.id],
      segmentKeys: ['pune-vips'],
      tags: ['vip'],
      isB2b: true,
      birthday: '1990-05-14',
      linkedUserId: USER_2,
    });
    expect(facts?.lifetimeSpend.amount).toBe(1_250_000n);
    expect(facts?.outstanding.amount).toBe(1_250_000n);
    expect(unwrapOrThrow(await b.facts.read(ORG_B, ravi.id))).toBeNull();
    const walkin = await insertCustomer(b, ORG_A, 'Walk-in');
    const empty = unwrapOrThrow(await b.facts.read(ORG_A, walkin.id));
    expect(empty).toMatchObject({
      visitCount: 0,
      segmentIds: [],
      firstPurchaseAt: null,
      linkedUserId: null,
    });
    expect(empty?.lifetimeSpend.amount).toBe(0n);
  });
};
