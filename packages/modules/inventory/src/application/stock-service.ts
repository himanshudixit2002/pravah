import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  adjustEvents,
  issueEvents,
  returnEvents,
  stockLowEvents,
  transferEvents,
} from '../domain/events';
import { type LowStockAlertView, type StockLevelView } from '../domain/read-models';
import {
  type AdjustCommand,
  type AdjustOutcome,
  type CancelTransferCommand,
  type DispatchTransferCommand,
  type IssueCommand,
  type IssueOutcome,
  type LowStockCheckOutcome,
  type OperationMeta,
  type ReceiveCommand,
  type ReceiveOutcome,
  type ReceiveTransferCommand,
  type ReturnCommand,
  type ReturnOutcome,
  type SetReorderLevelCommand,
  type TransferOutcome,
} from '../domain/operations';
import { type InventoryDeps } from './deps';
import { publishPending } from './events';

/**
 * The operations shared by member use cases and event handlers: run the unit of work, then hand
 * the events its outcome implies to the publisher (a no-op with Supabase, where the SQL function
 * appended them in its own transaction).
 */
export type StockServiceDeps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids'>;
export type TransferServiceDeps = Pick<InventoryDeps, 'transfers' | 'publisher' | 'ids'>;

export async function issueStock(
  deps: StockServiceDeps,
  command: IssueCommand,
  meta: OperationMeta,
): AsyncResult<IssueOutcome> {
  const outcome = await deps.stock.issue(command, meta);
  if (!outcome.ok) return outcome;
  await publishPending(
    deps.publisher,
    deps.ids,
    meta,
    command.organizationId,
    issueEvents(outcome.value),
  );
  return outcome;
}

/** Receipts publish nothing: purchasing emits `GoodsReceived` for the business fact. */
export function receiveStock(
  deps: StockServiceDeps,
  command: ReceiveCommand,
  meta: OperationMeta,
): AsyncResult<ReceiveOutcome> {
  return deps.stock.receive(command, meta);
}

export async function adjustStock(
  deps: StockServiceDeps,
  command: AdjustCommand,
  meta: OperationMeta,
): AsyncResult<AdjustOutcome> {
  const outcome = await deps.stock.adjust(command, meta);
  if (!outcome.ok) return outcome;
  await publishPending(
    deps.publisher,
    deps.ids,
    meta,
    command.organizationId,
    adjustEvents(outcome.value),
  );
  return outcome;
}

export async function returnStock(
  deps: StockServiceDeps,
  command: ReturnCommand,
  meta: OperationMeta,
): AsyncResult<ReturnOutcome> {
  const outcome = await deps.stock.returnStock(command, meta);
  if (!outcome.ok) return outcome;
  await publishPending(
    deps.publisher,
    deps.ids,
    meta,
    command.organizationId,
    returnEvents(outcome.value),
  );
  return outcome;
}

export async function setReorderLevel(
  deps: StockServiceDeps,
  command: SetReorderLevelCommand,
  meta: OperationMeta,
): AsyncResult<{ level: StockLevelView; alerts: LowStockAlertView[] }> {
  const outcome = await deps.stock.setReorderLevel(command, meta);
  if (!outcome.ok) return outcome;
  await publishPending(
    deps.publisher,
    deps.ids,
    meta,
    command.organizationId,
    stockLowEvents(outcome.value.alerts),
  );
  return outcome;
}

/** The job: alerts of several organizations publish per organization. */
export async function checkLowStock(
  deps: StockServiceDeps,
  organizationId: OrganizationId | null,
  meta: OperationMeta,
): AsyncResult<LowStockCheckOutcome> {
  const outcome = await deps.stock.checkLowStock(organizationId, meta);
  if (!outcome.ok) return outcome;
  const byOrganization = new Map<OrganizationId, typeof outcome.value.opened>();
  for (const alert of outcome.value.opened) {
    byOrganization.set(alert.organizationId, [
      ...(byOrganization.get(alert.organizationId) ?? []),
      alert,
    ]);
  }
  for (const [orgId, alerts] of byOrganization) {
    await publishPending(deps.publisher, deps.ids, meta, orgId, stockLowEvents(alerts));
  }
  return ok(outcome.value);
}

type TransferCommand = DispatchTransferCommand | ReceiveTransferCommand | CancelTransferCommand;

/** Dispatch, receive and cancel share their publishing: alerts the dispatch opened at the source. */
export async function runTransfer<C extends TransferCommand>(
  deps: TransferServiceDeps,
  command: C,
  meta: OperationMeta,
  operation: (command: C, meta: OperationMeta) => AsyncResult<TransferOutcome>,
): AsyncResult<TransferOutcome> {
  const outcome = await operation(command, meta);
  if (!outcome.ok) return outcome;
  await publishPending(
    deps.publisher,
    deps.ids,
    meta,
    command.organizationId,
    transferEvents(outcome.value),
  );
  return outcome;
}
