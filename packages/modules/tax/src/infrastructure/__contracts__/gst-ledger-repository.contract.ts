import { CommonErrors, Money, asId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import {
  FIXTURE_INVOICE,
  creditNoteIssuedPayload,
  invoiceIssuedPayload,
} from '../../domain/fixtures';
import { documentRef } from '../../domain/gst-ledger';
import {
  ledgerEntryFromCreditNoteIssued,
  ledgerEntryFromInvoiceIssued,
} from '../../domain/ledger-from-events';
import { TaxErrors } from '../../domain/errors';
import { type LedgerReversal } from '../../domain/ledger-reversal';
import { type GstLedgerRepository } from '../../domain/ports';
import { TaxPeriod } from '../../domain/tax-period';

const ORG_A = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const ORG_B = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const EVENT_1 = '77777777-7777-4777-8777-777777777771';
const EVENT_2 = '77777777-7777-4777-8777-777777777772';
const EVENT_3 = '77777777-7777-4777-8777-777777777773';
const UNKNOWN_INVOICE = '11111111-1111-4111-8111-111111111999';
const APRIL = TaxPeriod.unsafe('2026-04');

const voidBy = (reversedBy: string, at = '2026-05-02T09:00:00.000Z'): LedgerReversal => ({
  reversedBy,
  occurredAt: new Date(at),
  period: TaxPeriod.fromIso(at),
});

export const gstLedgerRepositoryContract: ContractSuite<GstLedgerRepository> = (factory) => {
  it('upserts, finds by document and keeps the first id on replay', async () => {
    const repo = await factory();
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT_1,
      counterpartyGstin: '29AAPFU0939F1ZV',
    });
    const saved = await repo.upsert(entry);
    expect(saved.ok && saved.value.id).toBe(EVENT_1);
    const found = await repo.findByDocument(ORG_A, documentRef('invoice', FIXTURE_INVOICE));
    expect(found.ok && found.value).toMatchObject({
      id: EVENT_1,
      documentNumber: 'INV/2026-27/0001',
      counterpartyGstin: '29AAPFU0939F1ZV',
      supplyCategory: 'b2b',
    });
    expect(found.ok && found.value?.taxable.amount).toBe(100_000n);
    expect(found.ok && found.value?.rateBuckets[0]?.cgst.amount).toBe(9_000n);
    expect(found.ok && found.value?.hsnLines[0]?.quantity?.toString()).toBe('2 pcs');
    expect(found.ok && found.value?.period.toString()).toBe('2026-04');
    const replay = await repo.upsert({
      ...entry,
      id: EVENT_2,
      documentNumber: 'INV/2026-27/0001-R',
    });
    expect(replay.ok && replay.value.id).toBe(EVENT_1);
    expect(replay.ok && replay.value.documentNumber).toBe('INV/2026-27/0001-R');
    const listed = await repo.listByPeriod(ORG_A, APRIL);
    expect(listed.ok && listed.value.length).toBe(1);
  });

  it('never overwrites a document recorded for another organization', async () => {
    const repo = await factory();
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT_1,
      counterpartyGstin: null,
    });
    await repo.upsert(entry);
    const hijack = await repo.upsert({ ...entry, id: EVENT_2, organizationId: ORG_B });
    expect(!hijack.ok && hijack.error.code).toBe(CommonErrors.Conflict.code);
    const kept = await repo.findByDocument(ORG_A, documentRef('invoice', FIXTURE_INVOICE));
    expect(kept.ok && kept.value?.id).toBe(EVENT_1);
    const theirs = await repo.findByDocument(ORG_B, documentRef('invoice', FIXTURE_INVOICE));
    expect(theirs).toEqual({ ok: true, value: null });
  });

  it('takes rupee documents only', async () => {
    const repo = await factory();
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT_1,
      counterpartyGstin: null,
    });
    const refused = await repo.upsert({ ...entry, total: Money.of(118_000, 'USD') });
    expect(!refused.ok && refused.error.code).toBe(TaxErrors.CurrencyMismatch.code);
    const nothing = await repo.findByDocument(ORG_A, documentRef('invoice', FIXTURE_INVOICE));
    expect(nothing).toEqual({ ok: true, value: null });
  });

  it('reverses once and keeps the reversal through later replays', async () => {
    const repo = await factory();
    const entry = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT_1,
      counterpartyGstin: null,
    });
    await repo.upsert(entry);
    const ref = documentRef('invoice', FIXTURE_INVOICE);
    const wrongOrg = await repo.reverse(ORG_B, ref, voidBy(EVENT_3));
    expect(wrongOrg).toEqual({ ok: true, value: false });
    const first = await repo.reverse(ORG_A, ref, voidBy(EVENT_2));
    expect(first).toEqual({ ok: true, value: true });
    const second = await repo.reverse(ORG_A, ref, voidBy(EVENT_3));
    expect(second).toEqual({ ok: true, value: false });
    await repo.upsert(entry);
    const found = await repo.findByDocument(ORG_A, ref);
    expect(found.ok && found.value?.reversedBy).toBe(EVENT_2);
    expect(found.ok && found.value?.total.amount).toBe(entry.total.amount);
  });

  it('parks a void that arrives before its document; the document arrives already voided', async () => {
    const repo = await factory();
    const ref = documentRef('invoice', UNKNOWN_INVOICE);
    const early = await repo.reverse(ORG_A, ref, voidBy(EVENT_2));
    expect(early).toEqual({ ok: true, value: true });
    const parked = await repo.findByDocument(ORG_A, ref);
    expect(parked.ok && parked.value).toMatchObject({
      reversedBy: EVENT_2,
      supplyCategory: 'exempt',
      documentNumber: UNKNOWN_INVOICE,
    });
    expect(parked.ok && parked.value?.total.isZero()).toBe(true);
    expect(parked.ok && parked.value?.period.toString()).toBe('2026-05');
    const redelivered = await repo.reverse(ORG_A, ref, voidBy(EVENT_3));
    expect(redelivered).toEqual({ ok: true, value: false });
    const issued = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({ invoiceId: UNKNOWN_INVOICE, invoiceNumber: 'INV-LATE' }),
      { eventId: EVENT_1, counterpartyGstin: null },
    );
    const saved = await repo.upsert(issued);
    expect(saved.ok && saved.value).toMatchObject({
      reversedBy: EVENT_2,
      documentNumber: 'INV-LATE',
      supplyCategory: issued.supplyCategory,
    });
    expect(saved.ok && saved.value.total.amount).toBe(issued.total.amount);
    expect(saved.ok && saved.value.period.toString()).toBe('2026-04');
    const otherOrg = await repo.reverse(ORG_B, ref, voidBy(EVENT_3));
    expect(otherOrg).toEqual({ ok: true, value: false });
  });

  it('scopes reads to the organization and the period, ordered by date then number', async () => {
    const repo = await factory();
    const later = ledgerEntryFromInvoiceIssued(
      invoiceIssuedPayload({
        invoiceId: '11111111-1111-4111-8111-111111111112',
        invoiceNumber: 'INV-2',
        issuedAt: '2026-04-20T10:00:00.000Z',
      }),
      { eventId: EVENT_2, counterpartyGstin: null },
    );
    const earlier = ledgerEntryFromInvoiceIssued(invoiceIssuedPayload(), {
      eventId: EVENT_1,
      counterpartyGstin: null,
    });
    const note = ledgerEntryFromCreditNoteIssued(
      creditNoteIssuedPayload({ issuedAt: '2026-05-02T10:00:00.000Z' }),
      {
        eventId: EVENT_3,
        counterpartyGstin: null,
        original: earlier,
      },
    );
    await repo.upsert(later);
    await repo.upsert(earlier);
    await repo.upsert(note);
    const april = await repo.listByPeriod(ORG_A, APRIL);
    expect(april.ok && april.value.map((e) => e.documentNumber)).toEqual([
      'INV/2026-27/0001',
      'INV-2',
    ]);
    const may = await repo.listByPeriod(ORG_A, APRIL.next());
    expect(may.ok && may.value.map((e) => e.documentType)).toEqual(['credit_note']);
    expect(may.ok && may.value[0]?.placeOfSupply).toBe('27');
    const other = await repo.listByPeriod(ORG_B, APRIL);
    expect(other).toEqual({ ok: true, value: [] });
    const otherDoc = await repo.findByDocument(ORG_B, documentRef('invoice', FIXTURE_INVOICE));
    expect(otherDoc).toEqual({ ok: true, value: null });
  });

  it('returns every row of a busy period, past any server row cap', async () => {
    const repo = await factory();
    const count = 1_234;
    for (let i = 0; i < count; i += 1) {
      const suffix = String(i).padStart(12, '0');
      await repo.upsert(
        ledgerEntryFromInvoiceIssued(
          invoiceIssuedPayload({
            invoiceId: `12121212-1212-4121-8121-${suffix}`,
            invoiceNumber: `POS-${suffix}`,
            customerId: null,
            taxable: 1_000n,
          }),
          { eventId: `34343434-3434-4343-8343-${suffix}`, counterpartyGstin: null },
        ),
      );
    }
    const listed = await repo.listByPeriod(ORG_A, APRIL);
    expect(listed.ok && listed.value.length).toBe(count);
    expect(listed.ok && new Set(listed.value.map((e) => e.documentId)).size).toBe(count);
    expect(listed.ok && listed.value[0]?.documentNumber).toBe('POS-000000000000');
    expect(listed.ok && listed.value.at(-1)?.documentNumber).toBe('POS-000000001233');
  });
};
