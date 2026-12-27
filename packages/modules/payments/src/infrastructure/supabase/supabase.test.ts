import { asId, Money, unlimitedEntitlements, unwrapOrThrow } from '@pravah/kernel';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { aPayment, at, refundId } from '../../domain/test-support';
import {
  InMemoryBillingInvoiceReader,
  InMemoryInvoiceOutstandingReader,
  InMemoryJobRunRecorder,
} from '../in-memory';
import {
  SupabaseGatewayAccountRepository,
  SupabaseGatewayCredentials,
} from './account-repositories';
import { asPaymentsDb } from './client';
import { mapDbError } from './errors';
import { SupabasePaymentEventStore } from './event-store';
import { createSupabasePayments } from './factory';
import { SupabasePaymentLinkRepository } from './link-repository';
import { SupabasePaymentRepository } from './payment-repository';
import {
  SupabaseReconciliationLedgerSource,
  SupabaseSettlementRepository,
} from './reconciliation-repositories';
import { ScriptedPaymentsDb } from './scripted-db';

const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PAYMENT = 'eeeeeeee-0000-4000-8000-000000000001';

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PAYMENT,
    organization_id: ORG,
    flow: 'business_collection',
    reference_type: 'invoice',
    reference_id: 'dddddddd-0000-4000-8000-000000000001',
    customer_id: 'cccccccc-0000-4000-8000-000000000001',
    provider: 'mock',
    collection_mode: 'route',
    gateway_order_id: 'order_mock_000001',
    gateway_payment_id: null,
    status: 'created',
    amount_minor: 118000,
    refunded_minor: 0,
    currency: 'INR',
    fee_minor: null,
    tax_minor: null,
    method: null,
    idempotency_key: 'pay-inv-0001',
    description: 'Invoice INV/2026-27/0001',
    metadata: {},
    authorized_at: null,
    captured_at: null,
    failed_at: null,
    failure_reason: null,
    version: 1,
    created_at: '2026-04-01T09:00:00.123+00:00',
    updated_at: '2026-04-01T09:00:00.123+00:00',
    created_by: null,
    updated_by: null,
    refunds: [],
    ...overrides,
  };
}

function readers() {
  return {
    invoices: new InMemoryInvoiceOutstandingReader(),
    billingInvoices: new InMemoryBillingInvoiceReader(),
    entitlements: unlimitedEntitlements,
    jobs: new InMemoryJobRunRecorder(),
  };
}

describe('createSupabasePayments over a real supabase-js client', () => {
  it('accepts createClient(...) and picks the mock without keys; razorpay needs its keys', () => {
    const client = createClient('http://127.0.0.1:54321', 'local-anon-key');
    const db = asPaymentsDb(client);
    expect(typeof db.rpc).toBe('function');
    expect(typeof db.from('payment_links').select('*').eq('id', PAYMENT).maybeSingle).toBe(
      'function',
    );
    const module = createSupabasePayments({ client, serviceClient: client, env: {}, ...readers() });
    expect(module.ok && module.value.deps.gateways.provider).toBe('mock');
    expect(module.ok && typeof module.value.useCases.handleWebhook.execute).toBe('function');
    const missing = createSupabasePayments({
      client,
      serviceClient: client,
      env: { PAYMENTS_PROVIDER: 'razorpay' },
      ...readers(),
    });
    expect(!missing.ok && missing.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('SupabasePaymentRepository', () => {
  it('creates orders with string amounts, through the service client for customers, and reads the row back', async () => {
    const user = new ScriptedPaymentsDb().onRpc('payments_create_order', {
      data: { created: true, payment: paymentRow() },
      error: null,
    });
    const service = new ScriptedPaymentsDb().onRpc('payments_create_order', {
      data: { created: false, payment: paymentRow() },
      error: null,
    });
    const repo = new SupabasePaymentRepository(user, service);
    const member = unwrapOrThrow(
      await repo.create({
        payment: aPayment(),
        onBehalfOfCustomer: false,
        actorId: null,
        correlationId: 'c',
      }),
    );
    expect(member.created).toBe(true);
    expect(member.payment.props.amount.equals(Money.of(118_000, 'INR'))).toBe(true);
    expect(member.payment.props.createdAt.toISOString()).toBe('2026-04-01T09:00:00.123Z');
    expect(user.last('payments_create_order')?.args).toMatchObject({
      p_payment_id: PAYMENT,
      p_org: ORG,
      p_amount_minor: '118000',
      p_currency: 'INR',
      p_collection_mode: 'route',
      p_gateway_order_id: 'order_mock_000001',
      p_idempotency_key: 'pay-inv-0001',
    });
    const customer = unwrapOrThrow(
      await repo.create({
        payment: aPayment(),
        onBehalfOfCustomer: true,
        actorId: null,
        correlationId: 'c',
      }),
    );
    expect(customer.created).toBe(false);
    expect(service.calls).toHaveLength(1);
  });

  it('reads refunds with numeric or string amounts and picks the written refund', async () => {
    const refundRow = {
      id: refundId(1),
      payment_id: PAYMENT,
      organization_id: ORG,
      gateway_refund_id: null,
      amount_minor: '50000',
      currency: 'INR',
      status: 'pending',
      reason: 'returned',
      idempotency_key: 'refund-key-1',
      failure_reason: null,
      created_by: null,
      created_at: '2026-04-01T10:00:00+00:00',
      processed_at: null,
    };
    const captured = paymentRow({
      status: 'captured',
      gateway_payment_id: 'pay_1',
      captured_at: '2026-04-01T09:01:00+00:00',
      method: 'upi',
      refunds: [refundRow],
    });
    const db = new ScriptedPaymentsDb()
      .onRpc('payments_record_refund', {
        data: { changed: true, refundId: refundId(1), payment: captured },
        error: null,
      })
      .onRpc('payments_get', { data: null, error: null });
    const repo = new SupabasePaymentRepository(db, db);
    const written = unwrapOrThrow(
      await repo.reserveRefund({
        paymentId: asId(PAYMENT),
        request: {
          refundId: refundId(1),
          amount: Money.of(50_000, 'INR'),
          reason: 'returned',
          idempotencyKey: 'refund-key-1',
          createdBy: null,
          at: at(0),
        },
        actorId: null,
        correlationId: 'corr-1',
      }),
    );
    expect(written.refund?.amount.amount).toBe(50_000n);
    expect(written.payment.refundable().amount).toBe(68_000n);
    expect(db.last('payments_record_refund')?.args).toMatchObject({
      p_amount_minor: '50000',
      p_correlation_id: 'corr-1',
    });
    expect(unwrapOrThrow(await repo.findById(asId(PAYMENT)))).toBeNull();
  });

  it('pages lists with a keyset cursor built from the last row', async () => {
    const rows = [1, 2, 3].map((n) =>
      paymentRow({
        id: `eeeeeeee-0000-4000-8000-00000000000${n}`,
        idempotency_key: `pay-key-000${n}`,
        created_at: `2026-04-01T09:0${n}:00+00:00`,
      }),
    );
    const db = new ScriptedPaymentsDb().onRpc('payments_list', { data: rows, error: null });
    const page = unwrapOrThrow(
      await new SupabasePaymentRepository(db, db).list({
        organizationId: asId(ORG),
        status: 'created',
        page: { limit: 2 },
      }),
    );
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    expect(db.last('payments_list')?.args).toMatchObject({
      p_org: ORG,
      p_status: 'created',
      p_limit: 3,
      p_before_at: null,
    });
    await new SupabasePaymentRepository(db, db).list({
      organizationId: asId(ORG),
      page: { limit: 2, cursor: page.nextCursor ?? '' },
    });
    expect(db.last('payments_list')?.args).toMatchObject({
      p_before_id: 'eeeeeeee-0000-4000-8000-000000000002',
    });
  });
});

describe('error and row mapping', () => {
  it('maps CODE: messages, RLS denials and unknown failures', () => {
    expect(mapDbError({ message: 'PAYMENTS_REFUND_EXCEEDS_AMOUNT: 100 left' }).code).toBe(
      'PAYMENTS_REFUND_EXCEEDS_AMOUNT',
    );
    expect(mapDbError({ message: 'CONFLICT: changed' }).code).toBe('CONFLICT');
    expect(mapDbError({ message: 'permission denied', code: '42501' }).code).toBe('FORBIDDEN');
    expect(mapDbError({ message: 'no session', code: '28000' }).code).toBe('UNAUTHENTICATED');
    expect(mapDbError({ message: 'duplicate key', code: '23505' }).code).toBe('CONFLICT');
    expect(mapDbError({ message: 'boom', code: 'XX000' }).code).toBe('UNEXPECTED');
  });

  it('reports rows that do not match their schema', async () => {
    const db = new ScriptedPaymentsDb().onRpc('payments_get', {
      data: { id: 'not-a-row' },
      error: null,
    });
    const result = await new SupabasePaymentRepository(db, db).findById(asId(PAYMENT));
    expect(!result.ok && result.error.code).toBe('ROW_SHAPE_INVALID');
  });
});

describe('other adapters', () => {
  it('sends the normalized webhook event with string amounts and reads the outcome', async () => {
    const db = new ScriptedPaymentsDb().onRpc('payments_apply_webhook', {
      data: {
        status: 'processed',
        eventId: 'ffffffff-0000-4000-8000-000000000001',
        paymentId: PAYMENT,
        errorCode: null,
      },
      error: null,
    });
    const outcome = unwrapOrThrow(
      await new SupabasePaymentEventStore(db).apply({
        provider: 'mock',
        providerEventId: 'evt_1',
        eventType: 'payment.captured',
        payload: { any: 'thing' },
        event: {
          kind: 'payment.captured',
          gatewayPaymentId: 'pay_1',
          gatewayOrderId: 'order_1',
          amount: Money.of(118_000, 'INR'),
          fee: Money.of(2_360, 'INR'),
          tax: null,
          method: 'upi',
          notes: { a: 'b' },
          at: at(5),
        },
        signatureValid: true,
        receivedAt: at(6),
        correlationId: 'corr-w',
      }),
    );
    expect(outcome).toMatchObject({ status: 'processed', paymentId: PAYMENT });
    expect(db.last('payments_apply_webhook')?.args).toMatchObject({
      p_provider_event_id: 'evt_1',
      p_signature_valid: true,
      p_event: {
        kind: 'payment.captured',
        amountMinor: '118000',
        currency: 'INR',
        feeMinor: '2360',
        taxMinor: null,
        at: '2026-04-01T09:00:05.000Z',
      },
    });
  });

  it('writes onboarding through the service client and the UPI profile through the member client', async () => {
    const accountRow = {
      organization_id: ORG,
      provider: 'mock',
      mode: 'route',
      status: 'active',
      linked_account_id: 'acc_1',
      credentials_ref: null,
      bank_details_masked: {
        ifsc: 'HDFC0001234',
        accountLast4: '9012',
        beneficiaryName: 'Chai Point',
      },
      upi_vpa: 'shop@ybl',
      payee_name: 'Chai Point',
      rejection_reason: null,
      activated_at: '2026-04-01T09:00:00+00:00',
      version: 2,
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    const user = new ScriptedPaymentsDb().onRpc('payments_update_collection_profile', {
      data: accountRow,
      error: null,
    });
    const service = new ScriptedPaymentsDb().onRpc('payments_save_gateway_account', {
      data: accountRow,
      error: null,
    });
    const repo = new SupabaseGatewayAccountRepository(user, service);
    const saved = unwrapOrThrow(
      await repo.save({ ...unwrapAccount(accountRow) }, 1, { actorId: null, correlationId: 'c' }),
    );
    expect(saved.version).toBe(2);
    expect(service.last('payments_save_gateway_account')?.args).toMatchObject({
      p_expected_version: 1,
      p_account: { mode: 'route', linkedAccountId: 'acc_1' },
    });
    await repo.updateProfile(asId(ORG), { upiVpa: 'shop@ybl', payeeName: null }, 2, {
      actorId: null,
      correlationId: 'c',
    });
    expect(user.last('payments_update_collection_profile')?.args).toEqual({
      p_org: ORG,
      p_upi_vpa: 'shop@ybl',
      p_payee_name: null,
      p_expected_version: 2,
    });
  });

  it('reads the collection account for checkout through the service client (customers cannot under RLS)', async () => {
    const accountRow = {
      organization_id: ORG,
      provider: 'mock',
      mode: 'route',
      status: 'active',
      linked_account_id: 'acc_1',
      credentials_ref: null,
      bank_details_masked: null,
      upi_vpa: null,
      payee_name: 'Chai Point',
      rejection_reason: null,
      activated_at: '2026-04-01T09:00:00+00:00',
      version: 1,
      updated_at: '2026-04-01T09:00:00+00:00',
    };
    const user = new ScriptedPaymentsDb();
    const service = new ScriptedPaymentsDb().onRpc('payments_gateway_account', {
      data: accountRow,
      error: null,
    });
    const account = unwrapOrThrow(
      await new SupabaseGatewayAccountRepository(user, service).findForCheckout(asId(ORG)),
    );
    expect(account?.payeeName).toBe('Chai Point');
    expect(user.calls).toEqual([]);
  });

  it('lists an invoice links newest first and maps ledger rows, settlements and vault secrets', async () => {
    const db = new ScriptedPaymentsDb()
      .onTable('payment_links', { data: [], error: null })
      .onRpc('payments_reconciliation_ledger', {
        data: [
          {
            payment_id: PAYMENT,
            organization_id: ORG,
            gateway_payment_id: 'pay_1',
            amount_minor: 100,
            currency: 'INR',
            flow: 'business_collection',
            reference_type: 'invoice',
            captured_at: '2026-04-01T09:00:00+00:00',
            recorded_in_sales: null,
          },
        ],
        error: null,
      })
      .onRpc('payments_upsert_settlements', { data: 1, error: null })
      .onRpc('payments_gateway_secret', {
        data: { keyId: 'rzp_live_x', keySecret: 's', webhookSecret: 'w' },
        error: null,
      });
    expect(
      unwrapOrThrow(
        await new SupabasePaymentLinkRepository(db).listByInvoice(
          asId(ORG),
          asId('dddddddd-0000-4000-8000-000000000001'),
        ),
      ),
    ).toEqual([]);
    expect(db.last('payment_links')?.filters).toEqual([
      ['organization_id', ORG],
      ['invoice_id', 'dddddddd-0000-4000-8000-000000000001'],
      ['order:created_at', false],
    ]);
    const ledger = unwrapOrThrow(
      await new SupabaseReconciliationLedgerSource(db).entries('mock', {
        from: at(0),
        to: at(86_400),
      }),
    );
    expect(ledger[0]).toMatchObject({ gatewayPaymentId: 'pay_1', recordedInSales: null });
    const synced = await new SupabaseSettlementRepository(db).upsert(
      'mock',
      null,
      [
        {
          providerSettlementId: 'setl_1',
          amount: Money.of(98, 'INR'),
          fees: Money.of(2, 'INR'),
          tax: Money.of(0, 'INR'),
          status: 'processed',
          utr: null,
          settledAt: at(0),
          gatewayPaymentIds: ['pay_1'],
        },
      ],
      { actorId: null, correlationId: 'c' },
    );
    expect(synced).toEqual({ ok: true, value: 1 });
    expect(db.last('payments_upsert_settlements')?.args).toMatchObject({
      p_settlements: [{ amountMinor: '98', gatewayPaymentIds: ['pay_1'] }],
    });
    const keys = unwrapOrThrow(
      await new SupabaseGatewayCredentials(null, db).forOrganization(asId(ORG)),
    );
    expect(keys?.keyId).toBe('rzp_live_x');
  });
});

function unwrapAccount(row: {
  organization_id: string;
  linked_account_id: string;
  upi_vpa: string;
  payee_name: string;
  version: number;
}) {
  return {
    organizationId: asId<'OrganizationId'>(row.organization_id),
    provider: 'mock' as const,
    mode: 'route' as const,
    status: 'active' as const,
    linkedAccountId: row.linked_account_id,
    credentialsRef: null,
    bankDetailsMasked: { ifsc: 'HDFC0001234', accountLast4: '9012', beneficiaryName: 'Chai Point' },
    upiVpa: row.upi_vpa,
    payeeName: row.payee_name,
    rejectionReason: null,
    activatedAt: at(0),
    version: row.version,
    updatedAt: at(0),
  };
}
