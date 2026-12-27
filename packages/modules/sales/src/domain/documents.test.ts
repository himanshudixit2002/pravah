import { Quantity, asId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DeliveryChallan, challanMachine } from './challan';
import { addDays } from './dates';
import { type ChallanId } from './ids';
import { Quotation, quotationMachine } from './quotation';
import { RecurringInvoice, nextRun, occurrence, validateSchedule, type RecurringSchedule } from './recurring';
import { SalesOrder, salesOrderMachine } from './sales-order';
import {
  FIXTURE_ACTOR,
  FIXTURE_BRANCH,
  FIXTURE_BUYER,
  FIXTURE_CUSTOMER,
  FIXTURE_NOW,
  FIXTURE_ORG,
  aLine,
  inr,
  priceFixture,
} from './testing/fixtures';

const content = () => ({
  branchId: FIXTURE_BRANCH,
  customerId: FIXTURE_CUSTOMER,
  customer: FIXTURE_BUYER,
  placeOfSupplyStateCode: '27',
  supplierStateCode: '27',
  reverseCharge: false,
  roundingPolicy: 'line' as const,
  priced: priceFixture([aLine({ id: 'a' })]),
  billDiscount: null,
  notes: null,
  terms: null,
});

describe('Quotation', () => {
  const make = (validUntil: string | null = '2026-04-20') => {
    const q = Quotation.create({
      ...content(),
      id: asId<'QuotationId'>('55555555-5555-4555-8555-555555555555'),
      organizationId: FIXTURE_ORG,
      currency: 'INR',
      validUntil,
      now: FIXTURE_NOW,
      actorId: FIXTURE_ACTOR,
    });
    if (!q.ok) throw new Error(q.error.toString());
    return q.value;
  };

  it('goes draft → sent → accepted → converted and records each step', () => {
    const q = make();
    expect(q.replace(content(), '2026-04-25', FIXTURE_NOW).ok).toBe(true);
    expect(q.send('QTN/2026-27/0001', '2026-27', FIXTURE_NOW).ok).toBe(true);
    expect(q.replace(content(), null, FIXTURE_NOW).ok).toBe(false);
    expect(q.accept('2026-04-12', FIXTURE_NOW).ok).toBe(true);
    expect(q.markConverted({ type: 'sales_order', id: 'x' }, FIXTURE_NOW).ok).toBe(true);
    const twice = q.markConverted({ type: 'invoice', id: 'y' }, FIXTURE_NOW);
    expect(!twice.ok && twice.error.code).toBe('SALES_ALREADY_CONVERTED');
    expect(q.snapshot()).toMatchObject({ status: 'converted', number: 'QTN/2026-27/0001', convertedTo: { type: 'sales_order', id: 'x' } });
    expect(quotationMachine.isTerminal('converted')).toBe(true);
  });

  it('expires after its validity and refuses acceptance then', () => {
    const q = make('2026-04-20');
    q.send('QTN/2026-27/0002', '2026-27', FIXTURE_NOW);
    const late = q.accept('2026-04-21', FIXTURE_NOW);
    expect(!late.ok && late.error.code).toBe('SALES_QUOTATION_EXPIRED');
    expect(q.expire('2026-04-20', FIXTURE_NOW)).toBe(false);
    expect(q.expire('2026-04-21', FIXTURE_NOW)).toBe(true);
    expect(q.status).toBe('expired');
    const rejected = make(null);
    rejected.send('QTN/2026-27/0003', '2026-27', FIXTURE_NOW);
    expect(rejected.reject('Too costly', FIXTURE_NOW).ok).toBe(true);
    expect(rejected.snapshot().rejectionReason).toBe('Too costly');
    const draftAccept = make().accept('2026-04-11', FIXTURE_NOW);
    expect(!draftAccept.ok && draftAccept.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('SalesOrder and DeliveryChallan', () => {
  it('runs the sales order machine', () => {
    const created = SalesOrder.create({
      ...content(),
      id: asId<'SalesOrderId'>('66666666-6666-4666-8666-666666666666'),
      organizationId: FIXTURE_ORG,
      currency: 'INR',
      quotationId: null,
      now: FIXTURE_NOW,
      actorId: FIXTURE_ACTOR,
    });
    if (!created.ok) throw new Error('setup');
    const so = created.value;
    expect(so.fulfil(null, FIXTURE_NOW).ok).toBe(false);
    expect(so.confirm('SO/2026-27/0001', '2026-27', FIXTURE_NOW).ok).toBe(true);
    expect(so.fulfil('inv-1', FIXTURE_NOW).ok).toBe(true);
    expect(so.snapshot()).toMatchObject({ status: 'fulfilled', invoiceId: 'inv-1' });
    expect(so.cancel('Too late', FIXTURE_NOW).ok).toBe(false);
    expect(salesOrderMachine.canTransition('draft', 'cancel')).toBe(true);
    expect(salesOrderMachine.isTerminal('cancelled')).toBe(true);
  });

  it('numbers, delivers and cancels challans', () => {
    const base = {
      id: asId<'ChallanId'>('77777777-7777-4777-8777-777777777777') as ChallanId,
      organizationId: FIXTURE_ORG,
      branchId: FIXTURE_BRANCH,
      purpose: 'job_work' as const,
      customerId: FIXTURE_CUSTOMER,
      customer: FIXTURE_BUYER,
      sourceType: null,
      sourceId: null,
      notes: null,
      createdAt: FIXTURE_NOW,
      createdBy: FIXTURE_ACTOR,
    };
    const line = { id: 'c1', lineNo: 1, productId: null, variantId: null, description: 'Fabric', hsnSac: '5208', quantity: Quantity.of(10, 'm'), value: inr(50_000) };
    expect(DeliveryChallan.create({ ...base, lines: [] }).ok).toBe(false);
    expect(DeliveryChallan.create({ ...base, lines: [{ ...line, quantity: Quantity.of(0) }] }).ok).toBe(false);
    const created = DeliveryChallan.create({ ...base, lines: [line] });
    if (!created.ok) throw new Error('setup');
    const challan = created.value;
    challan.assignNumber('DC/2026-27/0001', '2026-27', '2026-04-10');
    expect(challan.markDelivered(FIXTURE_NOW).ok).toBe(true);
    expect(challan.cancel('Lost in transit', FIXTURE_NOW).ok).toBe(false);
    expect(challan.snapshot()).toMatchObject({ status: 'delivered', number: 'DC/2026-27/0001' });
    expect(challanMachine.transition('issued', 'cancel')).toEqual({ ok: true, value: 'cancelled' });
  });
});

describe('RecurringInvoice', () => {
  const schedule = (patch: Partial<RecurringSchedule> = {}): RecurringSchedule => ({
    frequency: 'monthly',
    interval: 1,
    startOn: '2026-01-31',
    endOn: null,
    maxRuns: null,
    ...patch,
  });

  it('anchors months to the start day and clamps short months', () => {
    expect([0, 1, 2, 3].map((n) => occurrence(schedule(), n))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrence(schedule({ frequency: 'quarterly', startOn: '2026-11-30' }), 1)).toBe('2027-02-28');
    expect(occurrence(schedule({ frequency: 'yearly', startOn: '2028-02-29' }), 1)).toBe('2029-02-28');
    expect(occurrence(schedule({ frequency: 'weekly', interval: 2, startOn: '2026-04-01' }), 2)).toBe('2026-04-29');
    expect(nextRun(schedule({ maxRuns: 2 }), 2)).toBeNull();
    expect(nextRun(schedule({ endOn: '2026-03-01' }), 2)).toBeNull();
  });

  it('produces strictly increasing run dates (property)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('weekly', 'monthly', 'quarterly', 'yearly'),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 0, max: 3000 }),
        (frequency, interval, offset) => {
          const s = schedule({ frequency, interval, startOn: addDays('2025-01-01', offset) });
          let previous = '';
          for (let n = 0; n < 24; n++) {
            const d = occurrence(s, n);
            expect(d > previous).toBe(true);
            previous = d;
          }
        },
      ),
    );
  });

  it('validates schedules and advances runs until the end', () => {
    expect(validateSchedule(schedule({ interval: 0 })).ok).toBe(false);
    expect(validateSchedule(schedule({ endOn: '2025-01-01' })).ok).toBe(false);
    expect(validateSchedule(schedule({ maxRuns: 0 })).ok).toBe(false);
    expect(validateSchedule(schedule({ startOn: '2026-13-01' })).ok).toBe(false);
    const created = RecurringInvoice.create({
      id: asId<'RecurringInvoiceId'>('88888888-8888-4888-8888-888888888888'),
      organizationId: FIXTURE_ORG,
      name: 'Monthly retainer',
      template: {
        branchId: FIXTURE_BRANCH,
        customerId: FIXTURE_CUSTOMER,
        customer: FIXTURE_BUYER,
        placeOfSupplyStateCode: null,
        reverseCharge: false,
        lines: [aLine({ id: 'a' })],
        billDiscount: null,
        paymentTermsDays: 15,
        notes: null,
        terms: null,
      },
      schedule: schedule({ maxRuns: 2 }),
      autoIssue: true,
      createdBy: FIXTURE_ACTOR,
      now: FIXTURE_NOW,
    });
    if (!created.ok) throw new Error('setup');
    const r = created.value;
    expect(r.isDue('2026-01-30')).toBe(false);
    expect(r.isDue('2026-02-01')).toBe(true);
    const wrong = r.recordRun('2026-02-28', 'inv-x', FIXTURE_NOW);
    expect(!wrong.ok && wrong.error.code).toBe('SALES_SCHEDULE_INVALID');
    expect(r.recordRun('2026-01-31', 'inv-1', FIXTURE_NOW).ok).toBe(true);
    expect(r.pause(FIXTURE_NOW).ok).toBe(true);
    expect(r.isDue('2026-12-31')).toBe(false);
    expect(r.resume('2026-03-01', FIXTURE_NOW).ok).toBe(true);
    expect(r.snapshot()).toMatchObject({ status: 'ended', nextRunOn: null, runCount: 2 });
    expect(r.resume('2026-03-01', FIXTURE_NOW).ok).toBe(false);
  });
});
