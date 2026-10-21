import {
  CreditNoteIssued,
  InvoiceIssued,
  InvoiceVoided,
  VendorBillRecorded,
  type EventEnvelope,
} from '@pravah/events';
import { CommonErrors, SequentialIdGenerator, asId, err } from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FIXTURE_CREDIT_NOTE,
  FIXTURE_CUSTOMER,
  FIXTURE_INVOICE,
  FIXTURE_VENDOR,
  creditNoteIssuedPayload,
  invoiceIssuedPayload,
  vendorBillRecordedPayload,
} from '../../domain/fixtures';
import { documentRef } from '../../domain/gst-ledger';
import { TaxPeriod } from '../../domain/tax-period';
import { createInMemoryTax, type InMemoryTax } from '../../infrastructure/factories';
import { createTaxHandlers } from './index';

const ORG = WELL_KNOWN.organizationA;
const GSTIN = '27AAPFU0939F1ZV';
const VENDOR_GSTIN = '29AAPFU0939F1ZV';

describe('tax event handlers', () => {
  let harness = createTestHarness();
  let tax: InMemoryTax;
  let ids = new SequentialIdGenerator('99999999-0000-4000-8000-');

  const meta = () => ({
    id: ids.next(),
    occurredAt: harness.clock.now(),
    organizationId: ORG,
    correlationId: 'corr',
  });

  async function publish(event: EventEnvelope) {
    await harness.bus.publish([event]);
    const report = harness.bus.reports.at(-1);
    expect(report?.allSucceeded, JSON.stringify(report)).toBe(true);
    return report;
  }

  beforeEach(() => {
    harness = createTestHarness();
    ids = new SequentialIdGenerator('99999999-0000-4000-8000-');
    tax = createInMemoryTax({ clock: harness.clock, logger: harness.logger });
    harness.subscribe(tax.handlers);
    tax.fakes.gstins.setCustomerGstin(ORG, FIXTURE_CUSTOMER, GSTIN);
    tax.fakes.gstins.setVendorGstin(ORG, FIXTURE_VENDOR, VENDOR_GSTIN);
  });

  it('registers one uniquely named handler per consumed event', () => {
    const names = tax.handlers.map((h) => h.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.startsWith('tax.'))).toBe(true);
    expect(createTaxHandlers(tax.handlerDeps).map((h) => h.event)).toEqual([
      'InvoiceIssued',
      'InvoiceVoided',
      'CreditNoteIssued',
      'VendorBillRecorded',
    ]);
  });

  it('InvoiceIssued writes an output-tax row with the customer GSTIN and the event id', async () => {
    const event = InvoiceIssued.create(invoiceIssuedPayload(), meta());
    await publish(event);
    const row = await tax.fakes.ledger.findByDocument(ORG, documentRef('invoice', FIXTURE_INVOICE));
    expect(row.ok && row.value).toMatchObject({
      id: event.id,
      counterpartyGstin: GSTIN,
      supplyCategory: 'b2b',
      documentNumber: 'INV/2026-27/0001',
    });
    expect(row.ok && row.value?.period.equals(TaxPeriod.unsafe('2026-04'))).toBe(true);
    // Redelivery of the same event is skipped by the dispatcher; a fresh event for the same invoice replaces the row.
    await publish(event);
    const replay = InvoiceIssued.create(
      invoiceIssuedPayload({ invoiceNumber: 'INV/2026-27/0001-A' }),
      meta(),
    );
    await publish(replay);
    const all = tax.fakes.ledger.all();
    expect(all).toHaveLength(1);
    expect(all[0]?.documentNumber).toBe('INV/2026-27/0001-A');
    expect(all[0]?.id).toBe(event.id);
  });

  it('walk-in customers have no GSTIN and land in B2CS', async () => {
    await publish(InvoiceIssued.create(invoiceIssuedPayload({ customerId: null }), meta()));
    const row = await tax.fakes.ledger.findByDocument(ORG, documentRef('invoice', FIXTURE_INVOICE));
    expect(row.ok && row.value).toMatchObject({ counterpartyGstin: null, supplyCategory: 'b2cs' });
  });

  it('InvoiceVoided marks the row reversed and tolerates unknown invoices', async () => {
    const unknown = InvoiceVoided.create(
      {
        organizationId: ORG,
        invoiceId: FIXTURE_INVOICE,
        customerId: null,
        reason: 'x',
        voidedAt: '2026-04-16T00:00:00.000Z',
        grandTotal: { amount: '0', currency: 'INR' },
      },
      meta(),
    );
    await publish(unknown);
    expect(harness.logger.records.some((r) => r.message.includes('without a ledger row'))).toBe(
      true,
    );
    await publish(InvoiceIssued.create(invoiceIssuedPayload(), meta()));
    const voided = InvoiceVoided.create(
      {
        organizationId: ORG,
        invoiceId: FIXTURE_INVOICE,
        customerId: FIXTURE_CUSTOMER,
        reason: 'duplicate',
        voidedAt: '2026-04-16T00:00:00.000Z',
        grandTotal: { amount: '118000', currency: 'INR' },
      },
      meta(),
    );
    await publish(voided);
    const row = await tax.fakes.ledger.findByDocument(ORG, documentRef('invoice', FIXTURE_INVOICE));
    expect(row.ok && row.value?.reversedBy).toBe(voided.id);
    const gstr1 = await tax.queries.getGstr1.execute(
      { period: '2026-04' },
      {
        ...tax.handlerDeps,
        organizationId: ORG,
        actorId: WELL_KNOWN.ownerA,
        permissions: '*',
        branchIds: null,
        isPlatformAdmin: false,
        correlationId: 'c',
        clock: harness.clock,
        logger: harness.logger,
      },
    );
    expect(gstr1.ok && gstr1.value.totals.invoices).toBe(0);
  });

  it('CreditNoteIssued inherits from the invoice row and reduces output tax', async () => {
    await publish(
      InvoiceIssued.create(invoiceIssuedPayload({ interState: true, customerId: null }), meta()),
    );
    await publish(
      CreditNoteIssued.create(
        creditNoteIssuedPayload({ interState: true, customerId: null }),
        meta(),
      ),
    );
    const note = await tax.fakes.ledger.findByDocument(
      ORG,
      documentRef('credit_note', FIXTURE_CREDIT_NOTE),
    );
    expect(note.ok && note.value).toMatchObject({
      placeOfSupply: '29',
      supplyCategory: 'b2cs',
      isInterState: true,
      counterpartyGstin: null,
    });
    expect(note.ok && note.value?.igst.amount).toBe(1800n);
    const orphan = CreditNoteIssued.create(
      creditNoteIssuedPayload({
        creditNoteId: '22222222-2222-4222-8222-222222222299',
        invoiceId: '11111111-1111-4111-8111-111111111100',
      }),
      meta(),
    );
    await publish(orphan);
    const orphanRow = await tax.fakes.ledger.findByDocument(
      ORG,
      documentRef('credit_note', '22222222-2222-4222-8222-222222222299'),
    );
    expect(orphanRow.ok && orphanRow.value).toMatchObject({
      placeOfSupply: null,
      counterpartyGstin: GSTIN,
      supplyCategory: 'b2b',
    });
  });

  it('VendorBillRecorded writes the input-tax row with the vendor GSTIN', async () => {
    await publish(
      VendorBillRecorded.create(vendorBillRecordedPayload({ reverseCharge: true }), meta()),
    );
    const bill = tax.fakes.ledger.all()[0];
    expect(bill).toMatchObject({
      documentType: 'vendor_bill',
      counterpartyGstin: VENDOR_GSTIN,
      reverseCharge: true,
      supplyCategory: 'b2b',
    });
    expect(bill?.cgst.amount).toBe(4_500n);
  });

  it('reports adapter failures instead of throwing', async () => {
    const failing = createTaxHandlers({
      ledger: {
        ...tax.fakes.ledger,
        upsert: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
        reverse: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
        findByDocument: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
        listByPeriod: (o, p) => tax.fakes.ledger.listByPeriod(o, p),
      },
      gstins: {
        customerGstin: () =>
          Promise.resolve(err(CommonErrors.Unexpected({ reason: 'lookup down' }))),
        vendorGstin: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'lookup down' }))),
      },
    });
    const broken = createTestHarness();
    broken.subscribe(failing);
    await broken.bus.publish([
      InvoiceIssued.create(invoiceIssuedPayload(), meta()),
      InvoiceIssued.create(invoiceIssuedPayload({ customerId: null }), meta()),
      InvoiceVoided.create(
        {
          organizationId: ORG,
          invoiceId: FIXTURE_INVOICE,
          customerId: null,
          reason: 'x',
          voidedAt: '2026-04-16T00:00:00.000Z',
          grandTotal: { amount: '0', currency: 'INR' },
        },
        meta(),
      ),
      CreditNoteIssued.create(creditNoteIssuedPayload(), meta()),
      CreditNoteIssued.create(creditNoteIssuedPayload({ customerId: null }), meta()),
      VendorBillRecorded.create(vendorBillRecordedPayload(), meta()),
    ]);
    expect(broken.bus.reports.map((r) => r.allSucceeded)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(broken.bus.reports.every((r) => r.outcomes[0]?.errorCode === 'UNEXPECTED')).toBe(true);
    const gstinOnly = createTaxHandlers({
      ledger: tax.fakes.ledger,
      gstins: {
        customerGstin: () =>
          Promise.resolve(err(CommonErrors.Unexpected({ reason: 'lookup down' }))),
        vendorGstin: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'lookup down' }))),
      },
    });
    const partial = createTestHarness();
    partial.subscribe(gstinOnly);
    await partial.bus.publish([
      CreditNoteIssued.create(creditNoteIssuedPayload(), meta()),
      InvoiceIssued.create(invoiceIssuedPayload(), meta()),
    ]);
    expect(partial.bus.reports.map((r) => r.allSucceeded)).toEqual([false, false]);
    expect(asId<'OrganizationId'>(ORG)).toBe(ORG);
  });
});
