import { createInMemoryBillingPlans } from '@pravah/billing-plans';
import { InMemoryEventBus } from '@pravah/events';
import {
  asId,
  createActorContext,
  FixedClock,
  noopLogger,
  SequentialIdGenerator,
  unwrapOrThrow,
} from '@pravah/kernel';
import {
  anIssuedInvoice,
  aDraftInvoice,
  FIXTURE_CUSTOMER,
  FIXTURE_ORG,
  InMemoryInvoiceLookup,
  InMemorySalesStore,
  InMemoryStockGateway,
} from '@pravah/sales';
import { describe, expect, it } from 'vitest';
import { BillingPlansInvoiceReader } from './billing-invoice-reader';
import { SalesInvoiceOutstandingReader } from './sales-invoice-reader';

const SHOPPER = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000aa');

function salesFixture() {
  const store = new InMemorySalesStore(
    new InMemoryEventBus(),
    new SequentialIdGenerator(),
    new InMemoryStockGateway(),
  );
  const issued = anIssuedInvoice({ id: '11111111-1111-4111-8111-111111111111' });
  const draft = aDraftInvoice({ id: '22222222-2222-4222-8222-222222222222' });
  store.invoices.set(issued.id, issued.snapshot());
  store.invoices.set(draft.id, draft.snapshot());
  store.customerUsers.set(FIXTURE_CUSTOMER, SHOPPER);
  const lookup = new InMemoryInvoiceLookup(store);
  return {
    reader: new SalesInvoiceOutstandingReader({ outstanding: lookup, ownership: lookup }),
    issued,
    draft,
  };
}

describe('SalesInvoiceOutstandingReader over @pravah/sales', () => {
  it('reads what is due on an issued invoice and hides drafts', async () => {
    const { reader, issued, draft } = salesFixture();
    const payable = unwrapOrThrow(await reader.findForOrganization(FIXTURE_ORG, asId(issued.id)));
    expect(payable).toMatchObject({
      invoiceNumber: 'INV/2026-27/0001',
      customerId: FIXTURE_CUSTOMER,
      payable: true,
    });
    expect(payable?.outstanding.equals(issued.outstanding())).toBe(true);
    expect(unwrapOrThrow(await reader.findForOrganization(FIXTURE_ORG, asId(draft.id)))).toBeNull();
    const otherOrg = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(unwrapOrThrow(await reader.findForOrganization(otherOrg, asId(issued.id)))).toBeNull();
  });

  it('answers the customer read only for the linked customer', async () => {
    const { reader, issued } = salesFixture();
    const mine = unwrapOrThrow(await reader.findForCustomer(SHOPPER, FIXTURE_ORG, asId(issued.id)));
    expect(mine?.invoiceId).toBe(issued.id);
    const stranger = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000bb');
    expect(
      unwrapOrThrow(await reader.findForCustomer(stranger, FIXTURE_ORG, asId(issued.id))),
    ).toBeNull();
  });
});

describe('BillingPlansInvoiceReader over @pravah/billing-plans', () => {
  it('reads a platform invoice of the organization and nothing of another', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const billing = createInMemoryBillingPlans({
      clock,
      ids: new SequentialIdGenerator(),
      publisher: new InMemoryEventBus(),
    });
    const org = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    const service = createActorContext({
      organizationId: org,
      permissions: '*',
      clock,
      logger: noopLogger,
    });
    const started = await billing.startSubscription.execute(
      { organizationId: org, planCode: 'growth', billingCycle: 'month' },
      service,
    );
    expect(started.ok).toBe(true);
    const invoices = unwrapOrThrow(await billing.deps.invoices.listByOrganization(org, 10));
    const first = invoices[0];
    if (first === undefined) throw new Error('expected a first-period invoice');
    const reader = new BillingPlansInvoiceReader(billing.deps.invoices);
    const payable = unwrapOrThrow(await reader.find(org, asId(first.id)));
    expect(payable).toMatchObject({ status: 'due', number: first.number });
    expect(payable?.total.equals(first.total)).toBe(true);
    const other = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(unwrapOrThrow(await reader.find(other, asId(first.id)))).toBeNull();
  });
});
