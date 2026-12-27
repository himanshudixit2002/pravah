import { describe, expect, it } from 'vitest';
import {
  createPaymentsHarness,
  INVOICE_A,
  inr,
  ORG_A,
  type PaymentsHarness,
} from '../infrastructure/test-kit';

async function paidOrder(h: PaymentsHarness, key: string) {
  const created = await h.module.useCases.createPaymentOrder.execute(
    {
      organizationId: ORG_A,
      flow: 'business_collection',
      referenceType: 'invoice',
      referenceId: INVOICE_A,
      idempotencyKey: key,
      amount: { amount: '10000', currency: 'INR' },
    },
    h.cashier,
  );
  if (!created.ok) throw new Error(created.error.toString());
  const paid = await h.module.useCases.simulateMockPayment.execute(
    { paymentId: created.value.payment.id, outcome: 'captured' },
    h.cashier,
  );
  if (!paid.ok) throw new Error(paid.error.toString());
  return paid.value.payment;
}

async function setup() {
  const h = createPaymentsHarness();
  await h.activateCollections();
  h.addInvoice();
  return h;
}

describe('RunReconciliation', () => {
  it('finds nothing when gateway and ledger agree, records the job run and syncs settlements', async () => {
    const h = await setup();
    await paidOrder(h, 'recon-order-0001');
    await paidOrder(h, 'recon-order-0002');
    h.clock.advanceDays(1);
    const result = await h.module.useCases.runReconciliation.execute({}, h.service);
    expect(result.ok && result.value.run).toMatchObject({
      runDate: '2026-04-01',
      status: 'completed',
      gatewayCount: 2,
      ledgerCount: 2,
      gatewayTotal: { amount: '20000', currency: 'INR' },
      mismatches: 0,
    });
    expect(result.ok && result.value.settlementsSynced).toBe(1);
    expect(h.module.fakes.jobs.runs).toEqual([
      expect.objectContaining({ name: 'payment_reconciliation', outcome: 'ok' }),
    ]);
    expect(h.module.fakes.jobs.runs[0]?.meta).toMatchObject({
      runDate: '2026-04-01',
      mismatches: 0,
    });
    const settlements = await h.module.queries.listSettlements.execute(
      { organizationId: null },
      h.admin,
    );
    expect(settlements.ok && settlements.value.items[0]).toMatchObject({
      paymentCount: 2,
      fees: { amount: '400', currency: 'INR' },
    });
  });

  it('flags a captured gateway payment we have no record of, and a receipt sales never recorded', async () => {
    const h = await setup();
    const ours = await paidOrder(h, 'recon-order-0003');
    h.module.mock?.gateway.state.addPayment({
      orderId: null,
      amount: inr(5_000),
      status: 'captured',
      method: 'upi',
      fee: null,
      tax: null,
      notes: {},
    });
    h.module.fakes.store.salesReceipts = new Set();
    h.clock.advanceDays(1);
    const result = await h.module.useCases.runReconciliation.execute(
      { runDate: '2026-04-01' },
      h.service,
    );
    expect(result.ok && result.value.run.mismatches).toBe(2);
    const mismatches = await h.module.queries.listMismatches.execute({}, h.admin);
    expect(
      mismatches.ok && mismatches.value.items.map((m) => [m.kind, m.details.ledger]).sort(),
    ).toEqual([
      ['missing_in_ledger', 'payment_records'],
      ['missing_in_ledger', 'payments'],
    ]);
    // Once sales records the receipt, re-running the day replaces the mismatches.
    h.module.fakes.store.salesReceipts = new Set([ours.gatewayPaymentId ?? '']);
    const rerun = await h.module.useCases.runReconciliation.execute(
      { runDate: '2026-04-01' },
      h.service,
    );
    expect(rerun.ok && rerun.value.run.mismatches).toBe(1);
    const runs = await h.module.queries.listReconciliationRuns.execute({}, h.admin);
    expect(runs.ok && runs.value.items).toHaveLength(1);
  });

  it('is an operator job: members cannot run it or read its results', async () => {
    const h = await setup();
    const run = await h.module.useCases.runReconciliation.execute({}, h.owner);
    expect(!run.ok && run.error.code).toBe('FORBIDDEN');
    const mismatches = await h.module.queries.listMismatches.execute({}, h.owner);
    expect(!mismatches.ok && mismatches.error.code).toBe('FORBIDDEN');
  });

  it('records a failed run when the gateway cannot be read', async () => {
    const h = createPaymentsHarness({ provider: 'stripe' });
    const result = await h.module.useCases.runReconciliation.execute(
      { runDate: '2026-04-01' },
      h.service,
    );
    expect(!result.ok && result.error.code).toBe('PAYMENTS_GATEWAY_NOT_CONFIGURED');
    const runs = await h.module.queries.listReconciliationRuns.execute({}, h.service);
    expect(runs.ok && runs.value.items[0]?.status).toBe('failed');
    expect(runs.ok && runs.value.items[0]?.error).toMatch(/^PAYMENTS_GATEWAY_NOT_CONFIGURED/);
    expect(h.module.fakes.jobs.runs[0]?.outcome).toBe('failed');
  });
});
