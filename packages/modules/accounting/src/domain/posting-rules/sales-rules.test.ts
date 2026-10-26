import { InvoiceIssued, parseDomainEvent, type EventMeta } from '@pravah/events';
import { Money, SequentialIdGenerator, asId, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { AccountMapping } from '../account-mapping';
import { accountFromRecord, chartTemplate, instantiateTemplate } from '../chart-templates';
import { DEFAULT_ACCOUNTING_SETTINGS } from '../settings';
import { netSalesOf } from './sales';
import { defaultPostingRules, isEventNamed } from './index';

const ids = new SequentialIdGenerator('77777777-0000-4000-8000-');
const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const AT = '2026-04-10T10:00:00.000Z';
const inr = (minor: number) => ({ amount: String(minor), currency: 'INR' });
const accounts = instantiateTemplate(unwrapOrThrow(chartTemplate('retail')), ORG, () =>
  ids.next(),
).map((r) => accountFromRecord(r, new Date(AT)));
const codes = new Map(accounts.map((a) => [a.id, a.code]));
const context = {
  mapping: AccountMapping.fromAccounts(accounts),
  settings: DEFAULT_ACCOUNTING_SETTINGS,
  bankAccounts: [],
};

const line = (taxable: number, discount: number) => ({
  lineId: ids.next(),
  productId: null,
  variantId: null,
  categoryId: null,
  description: 'Item',
  hsnSac: null,
  quantity: { scaled: '1000', unit: 'pcs' },
  unitPrice: inr(taxable + discount),
  discount: inr(discount),
  taxableAmount: inr(taxable),
  taxAmount: inr(0),
  total: inr(taxable),
});

function invoice(patch: Partial<Parameters<typeof InvoiceIssued.create>[0]>) {
  const meta: EventMeta = { id: ids.next(), occurredAt: new Date(AT), organizationId: ORG };
  return unwrapOrThrow(
    parseDomainEvent(
      InvoiceIssued.create(
        {
          organizationId: ORG,
          branchId: null,
          invoiceId: ids.next(),
          invoiceNumber: 'INV/1',
          customerId: null,
          issuedAt: AT,
          dueAt: null,
          placeOfSupplyStateCode: '27',
          reverseCharge: false,
          currency: 'INR',
          subtotal: inr(120_000),
          discountTotal: inr(20_000),
          taxTotal: inr(18_000),
          roundOff: inr(0),
          grandTotal: inr(118_000),
          taxBreakup: [
            {
              taxType: 'CGST',
              rateBasisPoints: '900',
              taxableAmount: inr(100_000),
              taxAmount: inr(9_000),
            },
            {
              taxType: 'SGST',
              rateBasisPoints: '900',
              taxableAmount: inr(100_000),
              taxAmount: inr(9_000),
            },
          ],
          lines: [line(60_000, 10_000), line(40_000, 10_000)],
          fingerprint: 'fp',
          ...patch,
        },
        meta,
      ),
    ),
  );
}

describe('invoice posting details', () => {
  it("credits sales at the lines' taxable value (net of every discount, ADR-0012)", () => {
    const event = invoice({});
    expect(isEventNamed(event, 'InvoiceIssued')).toBe(true);
    expect(isEventNamed(event, 'InvoiceVoided')).toBe(false);
    if (!isEventNamed(event, 'InvoiceIssued')) throw new Error('narrowing');
    expect(netSalesOf(event.payload)).toEqual(Money.of(100_000, 'INR'));
    expect(netSalesOf({ ...event.payload, lines: [] })).toEqual(Money.of(100_000, 'INR'));
    const draft = unwrapOrThrow(defaultPostingRules().build(event, context));
    expect(
      draft?.lines.map((l) => [
        codes.get(l.accountId),
        l.debit?.amount ?? 0n,
        l.credit?.amount ?? 0n,
      ]),
    ).toEqual([
      ['1200', 118_000n, 0n],
      ['4000', 0n, 100_000n],
      ['2100', 0n, 9_000n],
      ['2110', 0n, 9_000n],
    ]);
  });

  it('books no output tax under supplier-side reverse charge', () => {
    const event = invoice({ reverseCharge: true, taxTotal: inr(18_000), grandTotal: inr(100_000) });
    const draft = unwrapOrThrow(defaultPostingRules().build(event, context));
    expect(draft?.lines.map((l) => codes.get(l.accountId))).toEqual(['1200', '4000']);
    expect(draft?.lines[0]?.debit?.amount).toBe(100_000n);
  });
});
