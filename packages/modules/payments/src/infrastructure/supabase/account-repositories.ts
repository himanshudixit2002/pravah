import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type GatewayAccount } from '../../domain/gateway-account';
import { type GatewaySubscription } from '../../domain/gateway-subscription';
import { type PaymentId, type TransferId } from '../../domain/ids';
import {
  type CommandMeta,
  type GatewayAccountRepository,
  type GatewayCredentials,
  type GatewayKeys,
  type GatewaySubscriptionRepository,
  type TransferRepository,
} from '../../domain/ports';
import { type Transfer } from '../../domain/transfer';
import { callRpc, PAYMENT_TABLES, selectOne, type PaymentsDb } from './client';
import {
  AccountRowSchema,
  SubscriptionRowSchema,
  toAccount,
  toSubscription,
  toTransfer,
  TransferRowSchema,
} from './rows-records';

/**
 * `gateway_accounts`: members read through `payments_gateway_account`; onboarding results are written
 * through the service client only (server-held, `payments_save_gateway_account`); the UPI profile
 * through the member's own client (`payments_update_collection_profile`, billing.manage).
 */
export class SupabaseGatewayAccountRepository implements GatewayAccountRepository {
  constructor(
    private readonly db: PaymentsDb,
    private readonly serviceDb: PaymentsDb,
  ) {}

  find(organizationId: OrganizationId): AsyncResult<GatewayAccount | null> {
    return this.read(this.db, organizationId);
  }

  findForCheckout(organizationId: OrganizationId): AsyncResult<GatewayAccount | null> {
    return this.read(this.serviceDb, organizationId);
  }

  private async read(
    db: PaymentsDb,
    organizationId: OrganizationId,
  ): AsyncResult<GatewayAccount | null> {
    const row = await callRpc(
      db,
      'payments_gateway_account',
      { p_org: organizationId },
      AccountRowSchema.nullable(),
    );
    return row.ok ? ok(row.value === null ? null : toAccount(row.value)) : row;
  }

  async save(
    account: GatewayAccount,
    expectedVersion: number | null,
    _meta: CommandMeta,
  ): AsyncResult<GatewayAccount> {
    const row = await callRpc(
      this.serviceDb,
      'payments_save_gateway_account',
      {
        p_org: account.organizationId,
        p_expected_version: expectedVersion,
        p_account: {
          provider: account.provider,
          mode: account.mode,
          status: account.status,
          linkedAccountId: account.linkedAccountId,
          credentialsRef: account.credentialsRef,
          bankDetailsMasked: account.bankDetailsMasked,
          upiVpa: account.upiVpa,
          payeeName: account.payeeName,
          rejectionReason: account.rejectionReason,
          activatedAt: account.activatedAt?.toISOString() ?? null,
        },
      },
      AccountRowSchema,
    );
    return row.ok ? ok(toAccount(row.value)) : row;
  }

  async updateProfile(
    organizationId: OrganizationId,
    profile: { readonly upiVpa: string | null; readonly payeeName: string | null },
    expectedVersion: number,
    _meta: CommandMeta,
  ): AsyncResult<GatewayAccount> {
    const row = await callRpc(
      this.db,
      'payments_update_collection_profile',
      {
        p_org: organizationId,
        p_upi_vpa: profile.upiVpa,
        p_payee_name: profile.payeeName,
        p_expected_version: expectedVersion,
      },
      AccountRowSchema,
    );
    return row.ok ? ok(toAccount(row.value)) : row;
  }
}

const ReservedTransferSchema = z.object({ created: z.boolean(), transfer: TransferRowSchema });

/** `payment_transfers` over the worker's (service) client. */
export class SupabaseTransferRepository implements TransferRepository {
  constructor(private readonly db: PaymentsDb) {}

  async findByPayment(paymentId: PaymentId): AsyncResult<Transfer | null> {
    const row = await selectOne(
      this.db.from(PAYMENT_TABLES.transfers).select('*').eq('payment_id', paymentId).maybeSingle(),
      TransferRowSchema,
      PAYMENT_TABLES.transfers,
    );
    return row.ok ? ok(row.value === null ? null : toTransfer(row.value)) : row;
  }

  async reserve(
    transfer: Transfer,
    _meta: CommandMeta,
  ): AsyncResult<{ readonly transfer: Transfer; readonly created: boolean }> {
    const result = await callRpc(
      this.db,
      'payments_reserve_transfer',
      {
        p_transfer_id: transfer.id,
        p_payment_id: transfer.paymentId,
        p_linked_account_id: transfer.linkedAccountId,
        p_amount_minor: transfer.amount.amount.toString(),
        p_platform_fee_minor: transfer.platformFee.amount.toString(),
      },
      ReservedTransferSchema,
    );
    return result.ok
      ? ok({ transfer: toTransfer(result.value.transfer), created: result.value.created })
      : result;
  }

  async complete(
    command: CommandMeta & {
      readonly transferId: TransferId;
      readonly gatewayTransferId: string | null;
      readonly status: Transfer['status'];
      readonly processedAt: Date | null;
      readonly failureReason: string | null;
    },
  ): AsyncResult<Transfer> {
    const row = await callRpc(
      this.db,
      'payments_complete_transfer',
      {
        p_transfer_id: command.transferId,
        p_gateway_transfer_id: command.gatewayTransferId,
        p_status: command.status,
        p_processed_at: command.processedAt?.toISOString() ?? null,
        p_failure_reason: command.failureReason,
      },
      TransferRowSchema,
    );
    return row.ok ? ok(toTransfer(row.value)) : row;
  }
}

/** `gateway_subscriptions` (platform billing autopay); reads under RLS (billing.manage). */
export class SupabaseGatewaySubscriptionRepository implements GatewaySubscriptionRepository {
  constructor(private readonly db: PaymentsDb) {}

  async findLatest(organizationId: OrganizationId): AsyncResult<GatewaySubscription | null> {
    const row = await selectOne(
      this.db
        .from(PAYMENT_TABLES.subscriptions)
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      SubscriptionRowSchema,
      PAYMENT_TABLES.subscriptions,
    );
    return row.ok ? ok(row.value === null ? null : toSubscription(row.value)) : row;
  }

  async save(
    subscription: GatewaySubscription,
    _meta: CommandMeta,
  ): AsyncResult<GatewaySubscription> {
    const row = await callRpc(
      this.db,
      'payments_save_gateway_subscription',
      {
        p_subscription: {
          id: subscription.id,
          organizationId: subscription.organizationId,
          billingSubscriptionId: subscription.billingSubscriptionId,
          provider: subscription.provider,
          gatewaySubscriptionId: subscription.gatewaySubscriptionId,
          gatewayPlanId: subscription.gatewayPlanId,
          amountMinor: subscription.amount.amount.toString(),
          currency: subscription.amount.currency.code,
          status: subscription.status,
          shortUrl: subscription.shortUrl,
          currentStart: subscription.currentStart?.toISOString() ?? null,
          currentEnd: subscription.currentEnd?.toISOString() ?? null,
          cancelledAt: subscription.cancelledAt?.toISOString() ?? null,
        },
      },
      SubscriptionRowSchema,
    );
    return row.ok ? ok(toSubscription(row.value)) : row;
  }
}

const SecretSchema = z
  .object({
    keyId: z.string().min(1),
    keySecret: z.string().min(1),
    webhookSecret: z.string().min(1),
  })
  .nullable();

/** Platform keys from the environment; connected organizations' keys in Supabase Vault (service role). */
export class SupabaseGatewayCredentials implements GatewayCredentials {
  constructor(
    private readonly platformKeys: GatewayKeys | null,
    private readonly serviceDb: PaymentsDb,
  ) {}

  platform(): GatewayKeys | null {
    return this.platformKeys;
  }

  forOrganization(organizationId: OrganizationId): AsyncResult<GatewayKeys | null> {
    return callRpc(
      this.serviceDb,
      'payments_gateway_secret',
      { p_org: organizationId },
      SecretSchema,
    );
  }

  saveForOrganization(organizationId: OrganizationId, keys: GatewayKeys): AsyncResult<string> {
    return callRpc(
      this.serviceDb,
      'payments_store_gateway_secret',
      { p_org: organizationId, p_secret: { ...keys } },
      z.string().min(1),
    );
  }
}
