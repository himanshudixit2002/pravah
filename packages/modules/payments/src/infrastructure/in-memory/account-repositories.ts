import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type GatewayAccount } from '../../domain/gateway-account';
import { type GatewaySubscription } from '../../domain/gateway-subscription';
import { type PaymentId, type TransferId } from '../../domain/ids';
import {
  type CommandMeta,
  type GatewayAccountRepository,
  type GatewaySubscriptionRepository,
  type TransferRepository,
} from '../../domain/ports';
import { type Transfer } from '../../domain/transfer';
import { type InMemoryPaymentsStore } from './store';

/** In-memory `gateway_accounts` with optimistic versions (`payments_save_gateway_account`). */
export class InMemoryGatewayAccountRepository implements GatewayAccountRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  find(organizationId: OrganizationId): AsyncResult<GatewayAccount | null> {
    return Promise.resolve(ok(this.store.accounts.get(organizationId) ?? null));
  }

  findForCheckout(organizationId: OrganizationId): AsyncResult<GatewayAccount | null> {
    return this.find(organizationId);
  }

  save(
    account: GatewayAccount,
    expectedVersion: number | null,
    _meta: CommandMeta,
  ): AsyncResult<GatewayAccount> {
    const existing = this.store.accounts.get(account.organizationId);
    const expected = existing?.version ?? null;
    if (expected !== expectedVersion) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'gateway_account', expected: expectedVersion })),
      );
    }
    const saved: GatewayAccount = {
      ...account,
      version: existing === undefined ? 1 : existing.version + 1,
      updatedAt: this.store.clock.now(),
    };
    this.store.accounts.set(account.organizationId, saved);
    return Promise.resolve(ok(saved));
  }

  updateProfile(
    organizationId: OrganizationId,
    profile: { readonly upiVpa: string | null; readonly payeeName: string | null },
    expectedVersion: number,
    _meta: CommandMeta,
  ): AsyncResult<GatewayAccount> {
    const existing = this.store.accounts.get(organizationId);
    if (!existing)
      return Promise.resolve(err(CommonErrors.NotFound({ record: 'gateway_account' })));
    if (existing.version !== expectedVersion) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'gateway_account', expected: expectedVersion })),
      );
    }
    const saved: GatewayAccount = {
      ...existing,
      ...profile,
      version: existing.version + 1,
      updatedAt: this.store.clock.now(),
    };
    this.store.accounts.set(organizationId, saved);
    return Promise.resolve(ok(saved));
  }
}

/** In-memory `payment_transfers`: one transfer per payment. */
export class InMemoryTransferRepository implements TransferRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  findByPayment(paymentId: PaymentId): AsyncResult<Transfer | null> {
    return Promise.resolve(
      ok([...this.store.transfers.values()].find((t) => t.paymentId === paymentId) ?? null),
    );
  }

  reserve(
    transfer: Transfer,
    _meta: CommandMeta,
  ): AsyncResult<{ readonly transfer: Transfer; readonly created: boolean }> {
    const existing = [...this.store.transfers.values()].find(
      (t) => t.paymentId === transfer.paymentId,
    );
    if (existing) return Promise.resolve(ok({ transfer: existing, created: false }));
    this.store.transfers.set(transfer.id, transfer);
    return Promise.resolve(ok({ transfer, created: true }));
  }

  complete(
    command: CommandMeta & {
      readonly transferId: TransferId;
      readonly gatewayTransferId: string | null;
      readonly status: Transfer['status'];
      readonly processedAt: Date | null;
      readonly failureReason: string | null;
    },
  ): AsyncResult<Transfer> {
    const transfer = this.store.transfers.get(command.transferId);
    if (!transfer)
      return Promise.resolve(err(CommonErrors.NotFound({ record: 'payment_transfer' })));
    const next: Transfer = {
      ...transfer,
      gatewayTransferId: command.gatewayTransferId ?? transfer.gatewayTransferId,
      status: command.status,
      processedAt: command.processedAt ?? transfer.processedAt,
      failureReason: command.failureReason,
    };
    this.store.transfers.set(next.id, next);
    return Promise.resolve(ok(next));
  }
}

/** In-memory `gateway_subscriptions` (platform billing autopay). */
export class InMemoryGatewaySubscriptionRepository implements GatewaySubscriptionRepository {
  constructor(private readonly store: InMemoryPaymentsStore) {}

  findLatest(organizationId: OrganizationId): AsyncResult<GatewaySubscription | null> {
    const latest = [...this.store.subscriptions.values()]
      .filter((s) => s.organizationId === organizationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))[0];
    return Promise.resolve(ok(latest ?? null));
  }

  save(subscription: GatewaySubscription, _meta: CommandMeta): AsyncResult<GatewaySubscription> {
    const clash = [...this.store.subscriptions.values()].find(
      (s) =>
        s.id !== subscription.id &&
        s.provider === subscription.provider &&
        s.gatewaySubscriptionId === subscription.gatewaySubscriptionId,
    );
    if (clash)
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'gateway_subscription' })));
    this.store.subscriptions.set(subscription.id, subscription);
    return Promise.resolve(ok(subscription));
  }
}
