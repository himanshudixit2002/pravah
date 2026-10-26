import {
  decodeCursor,
  encodeCursor,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { type z } from 'zod';
import {
  type CancelTransferCommand,
  type CreateTransferCommand,
  type DispatchTransferCommand,
  type OperationMeta,
  type ReceiveTransferCommand,
  type TransferOutcome,
} from '../../domain/operations';
import { type TransferRepository } from '../../domain/ports';
import { type TransferQuery } from '../../domain/read-models';
import { Transfer } from '../../domain/transfer';
import { type TransferId } from '../../domain/types';
import { call, type InventoryClientLike } from './client';
import { receiveRequestsJson, transferLinesJson } from './params';
import { TransferJson, TransferOutcomeJson, pageJson, toAlert, toTransferProps } from './results';

function toOutcome(r: z.output<typeof TransferOutcomeJson>): TransferOutcome {
  return {
    transfer: Transfer.rehydrate(toTransferProps(r.transfer)),
    replayed: r.replayed,
    alerts: r.alerts.map(toAlert),
  };
}

/** Transfers over `inventory_transfer_*`: dispatch, receipt and cancellation move stock atomically. */
export class SupabaseTransferRepository implements TransferRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async create(command: CreateTransferCommand, _meta: OperationMeta): AsyncResult<Transfer> {
    const result = await call(
      this.client,
      'inventory_transfer_create',
      {
        p_org: command.organizationId,
        p_id: command.transferId,
        p_from_location: command.fromLocationId,
        p_to_location: command.toLocationId,
        p_lines: transferLinesJson(command.lines),
        p_notes: command.notes,
      },
      TransferOutcomeJson,
    );
    return result.ok ? ok(toOutcome(result.value).transfer) : result;
  }

  async findById(organizationId: OrganizationId, id: TransferId): AsyncResult<Transfer | null> {
    const result = await call(
      this.client,
      'inventory_get_transfer',
      { p_org: organizationId, p_transfer_id: id },
      TransferJson.nullable(),
    );
    if (!result.ok) return result;
    return ok(result.value === null ? null : Transfer.rehydrate(toTransferProps(result.value)));
  }

  async list(query: TransferQuery): AsyncResult<Page<Transfer>> {
    const result = await call(
      this.client,
      'inventory_list_transfers',
      {
        p_org: query.organizationId,
        p_status: query.status,
        p_location: query.locationId,
        p_limit: query.page.limit,
        p_cursor: query.page.cursor === undefined ? null : decodeCursor(query.page.cursor),
      },
      pageJson(TransferJson),
    );
    if (!result.ok) return result;
    return ok({
      items: result.value.items.map((t) => Transfer.rehydrate(toTransferProps(t))),
      nextCursor: result.value.nextCursor === null ? null : encodeCursor(result.value.nextCursor),
    });
  }

  async dispatch(
    command: DispatchTransferCommand,
    meta: OperationMeta,
  ): AsyncResult<TransferOutcome> {
    const result = await call(
      this.client,
      'inventory_transfer_dispatch',
      {
        p_org: command.organizationId,
        p_transfer_id: command.transferId,
        p_expected_version: command.expectedVersion,
        p_correlation_id: meta.correlationId,
      },
      TransferOutcomeJson,
    );
    return result.ok ? ok(toOutcome(result.value)) : result;
  }

  async receive(
    command: ReceiveTransferCommand,
    _meta: OperationMeta,
  ): AsyncResult<TransferOutcome> {
    const result = await call(
      this.client,
      'inventory_transfer_receive',
      {
        p_org: command.organizationId,
        p_transfer_id: command.transferId,
        p_receipt_id: command.receiptId,
        p_lines: command.lines === null ? null : receiveRequestsJson(command.lines),
        p_expected_version: command.expectedVersion,
      },
      TransferOutcomeJson,
    );
    return result.ok ? ok(toOutcome(result.value)) : result;
  }

  async cancel(command: CancelTransferCommand, _meta: OperationMeta): AsyncResult<TransferOutcome> {
    const result = await call(
      this.client,
      'inventory_transfer_cancel',
      {
        p_org: command.organizationId,
        p_transfer_id: command.transferId,
        p_reason: command.reason,
        p_expected_version: command.expectedVersion,
      },
      TransferOutcomeJson,
    );
    return result.ok ? ok(toOutcome(result.value)) : result;
  }
}
