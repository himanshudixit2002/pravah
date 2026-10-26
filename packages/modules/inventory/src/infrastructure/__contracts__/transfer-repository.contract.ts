import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type OperationMeta } from '../../domain/operations';
import { type StockRepository, type TransferRepository } from '../../domain/ports';
import { type LocationId, type TransferId, type VariantId } from '../../domain/types';

export interface TransferRepositoryFixture {
  readonly transfers: TransferRepository;
  readonly stock: StockRepository;
  readonly organizationId: OrganizationId;
  readonly fromLocationId: LocationId;
  readonly toLocationId: LocationId;
  readonly variantId: VariantId;
  readonly newTransferId: () => TransferId;
  readonly newId: () => string;
  readonly meta: OperationMeta;
}

/** Two-step transfers: numbered drafts, dispatch moves stock out, receipts bring it in once. */
export function transferRepositoryContract(
  factory: () => TransferRepositoryFixture | Promise<TransferRepositoryFixture>,
): void {
  it('creates, dispatches and receives a transfer, replaying a repeated receipt', async () => {
    const f = await factory();
    await f.stock.receive(
      {
        organizationId: f.organizationId,
        locationId: f.fromLocationId,
        reference: { type: 'opening', id: f.newId() },
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 4000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
        receivedAt: null,
      },
      f.meta,
    );
    const transferId = f.newTransferId();
    const created = await f.transfers.create(
      {
        organizationId: f.organizationId,
        transferId,
        fromLocationId: f.fromLocationId,
        toLocationId: f.toLocationId,
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 3000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
        notes: null,
      },
      f.meta,
    );
    expect(created.ok && created.value.status).toBe('draft');
    expect(created.ok && created.value.props.number).toMatch(/^TRF\/\d{4}-\d{2}\/\d{4}$/);
    const sent = await f.transfers.dispatch(
      { organizationId: f.organizationId, transferId, expectedVersion: null },
      f.meta,
    );
    expect(sent.ok && sent.value.transfer.status).toBe('dispatched');
    const receiptId = f.newId();
    const received = await f.transfers.receive(
      {
        organizationId: f.organizationId,
        transferId,
        receiptId,
        lines: null,
        expectedVersion: null,
      },
      f.meta,
    );
    expect(received.ok && received.value.transfer.status).toBe('received');
    const replay = await f.transfers.receive(
      {
        organizationId: f.organizationId,
        transferId,
        receiptId,
        lines: null,
        expectedVersion: null,
      },
      f.meta,
    );
    expect(replay.ok && replay.value.replayed).toBe(true);
    const level = await f.stock.findLevel(f.organizationId, f.variantId, f.toLocationId);
    expect(level.ok && level.value?.onHand).toBe(3000n);
    const found = await f.transfers.findById(f.organizationId, transferId);
    expect(found.ok && found.value?.status).toBe('received');
  });

  it('cancels a draft and refuses to dispatch it afterwards', async () => {
    const f = await factory();
    const transferId = f.newTransferId();
    await f.transfers.create(
      {
        organizationId: f.organizationId,
        transferId,
        fromLocationId: f.fromLocationId,
        toLocationId: f.toLocationId,
        lines: [
          {
            variantId: f.variantId,
            productId: null,
            quantity: 1000n,
            batchId: null,
            serialNumbers: [],
          },
        ],
        notes: null,
      },
      f.meta,
    );
    const cancelled = await f.transfers.cancel(
      { organizationId: f.organizationId, transferId, reason: null, expectedVersion: null },
      f.meta,
    );
    expect(cancelled.ok && cancelled.value.transfer.status).toBe('cancelled');
    const late = await f.transfers.dispatch(
      { organizationId: f.organizationId, transferId, expectedVersion: null },
      f.meta,
    );
    expect(!late.ok && late.error.code).toBe('INVALID_STATE_TRANSITION');
  });
}
