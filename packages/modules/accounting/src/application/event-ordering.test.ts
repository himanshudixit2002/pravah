import {
  InvoiceIssued,
  InvoiceVoided,
  InventoryIssued,
  type EventDefinition,
  type EventMeta,
} from '@pravah/events';
import { beforeEach, describe, expect, it } from 'vitest';
import { type z } from 'zod';
import { createAccountingTestKit, type AccountingTestKit } from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const AT = '2026-04-10T10:00:00.000Z';

describe('unordered, repeated delivery', () => {
  let kit: AccountingTestKit;
  const publish = async <N extends string, S extends z.ZodType>(
    definition: EventDefinition<N, S>,
    payload: z.input<S>,
  ) => {
    const meta: EventMeta = {
      id: kit.ids.next(),
      occurredAt: new Date(AT),
      organizationId: kit.organizationId,
    };
    await kit.bus.publish([definition.create(payload, meta)]);
    const report = kit.bus.reports.at(-1);
    if (!report) throw new Error('no report');
    return report;
  };
  const invoice = () => ({
    organizationId: kit.organizationId,
    branchId: null,
    invoiceId: uuid(1),
    invoiceNumber: 'INV/2026-27/0001',
    customerId: null,
    issuedAt: AT,
    dueAt: null,
    placeOfSupplyStateCode: '27',
    reverseCharge: false,
    currency: 'INR',
    subtotal: inr(1_000),
    discountTotal: inr(0),
    taxTotal: inr(0),
    roundOff: inr(0),
    grandTotal: inr(1_000),
    taxBreakup: [],
    lines: [],
    fingerprint: 'fp',
  });
  const stockIssue = () => ({
    organizationId: kit.organizationId,
    sourceType: 'invoice' as const,
    sourceId: uuid(1),
    lines: [],
    totalCost: inr(400),
  });
  const voided = () => ({
    organizationId: kit.organizationId,
    invoiceId: uuid(1),
    customerId: null,
    reason: 'duplicate',
    voidedAt: AT,
    grandTotal: inr(1_000),
  });

  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    kit.subscribe(kit.module.handlers);
  });

  it('reverses the COGS journal with the invoice when the stock issue arrived first', async () => {
    await publish(InvoiceIssued, invoice());
    await publish(InventoryIssued, stockIssue());
    await publish(InvoiceVoided, voided());
    expect(kit.db.findBySource(kit.organizationId, 'invoice', uuid(1))?.status).toBe('reversed');
    expect(kit.db.findBySource(kit.organizationId, 'inventory_issue', uuid(1))?.status).toBe(
      'reversed',
    );
    expect(kit.db.journalsOf(kit.organizationId)).toHaveLength(4);
  });

  it('posts no COGS for a stock issue that arrives after its invoice was voided', async () => {
    await publish(InvoiceIssued, invoice());
    await publish(InvoiceVoided, voided());
    const late = await publish(InventoryIssued, stockIssue());
    expect(late.allSucceeded).toBe(true);
    expect(kit.db.findBySource(kit.organizationId, 'inventory_issue', uuid(1))).toBeNull();
    expect(
      kit.logger.records.some(
        (r) => r.message === 'source document already voided; nothing posted',
      ),
    ).toBe(true);
  });

  it('still posts COGS for orders, whose source is not an invoice journal', async () => {
    const report = await publish(InventoryIssued, {
      ...stockIssue(),
      sourceType: 'order',
      sourceId: uuid(2),
    });
    expect(report.allSucceeded).toBe(true);
    expect(kit.db.findBySource(kit.organizationId, 'inventory_issue', uuid(2))?.status).toBe(
      'posted',
    );
  });
});
