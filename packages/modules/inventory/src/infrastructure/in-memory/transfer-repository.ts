import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type Result,
} from '@pravah/kernel';
import { InventoryErrors } from '../../domain/errors';
import { requireTracked } from '../../domain/lines';
import { fiscalYearOf, transferNumber } from '../../domain/numbering';
import {
  type CancelTransferCommand,
  type CreateTransferCommand,
  type DispatchTransferCommand,
  type OperationMeta,
  type ReceiveTransferCommand,
  type TransferOutcome,
} from '../../domain/operations';
import { type TransferRepository } from '../../domain/ports';
import { type TransferQuery, type VariantFacts } from '../../domain/read-models';
import { sameReference } from '../../domain/references';
import { addIncoming } from '../../domain/stock-level';
import { Transfer, type LineMovement, type TransferLineDraft } from '../../domain/transfer';
import { transition } from '../../domain/transfer-state';
import { type LocationId, type TransferId } from '../../domain/types';
import { type InMemoryInventoryDatabase } from './database';
import { InMemoryEngine, type MovementContext } from './engine';
import { inScope, keysetPage } from './views';

/** Map-backed `TransferRepository`; dispatch, receive and cancel move stock like the SQL functions. */
export class InMemoryTransferRepository implements TransferRepository {
  private readonly engine: InMemoryEngine;

  constructor(private readonly db: InMemoryInventoryDatabase) {
    this.engine = new InMemoryEngine(db);
  }

  create(command: CreateTransferCommand, meta: OperationMeta): AsyncResult<Transfer> {
    return this.db.atomically(async () => {
      const existing = this.db.transfers.get(command.transferId);
      if (existing !== undefined) {
        return existing.organizationId === command.organizationId
          ? ok(Transfer.rehydrate(existing))
          : err(CommonErrors.Conflict({ transferId: command.transferId }));
      }
      const from = this.engine.location(command.organizationId, command.fromLocationId);
      if (!from.ok) return from;
      const to = this.engine.location(command.organizationId, command.toLocationId);
      if (!to.ok) return to;
      const drafts: TransferLineDraft[] = [];
      for (const line of command.lines) {
        const resolved = await this.engine.resolve(command.organizationId, line);
        if (!resolved.ok) return resolved;
        const facts = requireTracked(resolved.value);
        if (!facts.ok) return facts;
        if (line.batchId !== null) {
          const batch = this.engine.resolveBatch(facts.value, line.batchId, null, 0n, meta.now);
          if (!batch.ok) return batch;
        }
        drafts.push({
          id: this.db.ids.next<'StockTransferLineId'>(),
          variantId: facts.value.variantId,
          productId: facts.value.productId,
          unit: facts.value.unit,
          quantity: line.quantity,
          batchId: line.batchId,
          serialNumbers: line.serialNumbers,
        });
      }
      const created = Transfer.create({
        id: command.transferId,
        organizationId: command.organizationId,
        number: this.nextNumber(command.organizationId, meta.now),
        fromLocationId: from.value.id,
        toLocationId: to.value.id,
        notes: command.notes,
        currency: this.db.currencyOf(command.organizationId),
        lines: drafts,
        createdBy: meta.actorId,
        now: meta.now,
      });
      if (!created.ok) return created;
      this.db.transfers.set(created.value.id, created.value.props);
      return ok(created.value);
    });
  }

  findById(organizationId: OrganizationId, id: TransferId): AsyncResult<Transfer | null> {
    const props = this.db.transfers.get(id);
    return Promise.resolve(
      ok(props?.organizationId === organizationId ? Transfer.rehydrate(props) : null),
    );
  }

  list(query: TransferQuery): AsyncResult<Page<Transfer>> {
    const rows = [...this.db.transfers.values()]
      .filter(
        (t) =>
          t.organizationId === query.organizationId &&
          (query.status === null || t.status === query.status) &&
          (query.locationId === null ||
            t.fromLocationId === query.locationId ||
            t.toLocationId === query.locationId) &&
          (inScope(query.branchIds, t.fromLocationId) || inScope(query.branchIds, t.toLocationId)),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
    // Newest first: the key inverts time so a larger key means an older row.
    const keyOf = (t: (typeof rows)[number]) => [
      String(9e15 - t.createdAt.getTime()).padStart(16, '0'),
      invert(t.id),
    ];
    const page = keysetPage(rows, query.page, keyOf);
    return Promise.resolve(
      ok({ items: page.items.map((p) => Transfer.rehydrate(p)), nextCursor: page.nextCursor }),
    );
  }

  dispatch(command: DispatchTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome> {
    return this.db.atomically(async () => {
      const loaded = this.load(command.organizationId, command.transferId, command.expectedVersion);
      if (!loaded.ok) return loaded;
      const transfer = loaded.value;
      const from = this.engine.location(command.organizationId, transfer.props.fromLocationId);
      if (!from.ok) return from;
      const to = this.engine.location(command.organizationId, transfer.props.toLocationId);
      if (!to.ok) return to;
      const allowed = transition(transfer.status, 'dispatch');
      if (!allowed.ok) return allowed;
      const settings = this.engine.settingsOf(command.organizationId);
      const costs = new Map<Transfer['lines'][number]['id'], bigint>();
      const touched: { facts: VariantFacts; locationId: LocationId }[] = [];
      for (const line of [...transfer.lines].sort(lineOrder)) {
        const facts = await this.engine.resolve(command.organizationId, {
          variantId: line.variantId,
          productId: null,
        });
        if (!facts.ok) return facts;
        const out = this.engine.outflow({
          facts: facts.value,
          location: from.value,
          quantity: line.quantity,
          batchId: line.batchId,
          allowNegative: settings.allowNegativeStock,
          settings,
          serials: line.serialNumbers,
          serialAction: 'dispatch',
          picking: 'unbatched',
          movement: this.context(
            'transfer_out',
            { type: 'transfer', id: transfer.id },
            transfer.id,
            null,
            meta,
          ),
        });
        if (!out.ok) return out;
        costs.set(line.id, out.value.cost);
        const incoming = this.engine.positionOf(facts.value, to.value.id, meta.now);
        this.engine.savePosition(addIncoming(incoming, line.quantity, meta.now));
        touched.push({ facts: facts.value, locationId: from.value.id });
      }
      const sent = transfer.dispatch(costs, meta.actorId, meta.now);
      if (!sent.ok) return sent;
      this.save(sent.value);
      return ok({
        transfer: this.reload(sent.value.id),
        replayed: false,
        alerts: this.engine.alertsFor(touched, meta.now),
      });
    });
  }

  receive(command: ReceiveTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome> {
    return this.db.atomically(async () => {
      const reference = { type: 'transfer_receipt' as const, id: command.receiptId };
      const replay = this.db.movements.some(
        (m) => m.organizationId === command.organizationId && sameReference(m.reference, reference),
      );
      const current = this.db.transfers.get(command.transferId);
      if (replay && current?.organizationId === command.organizationId) {
        return ok({ transfer: Transfer.rehydrate(current), replayed: true, alerts: [] });
      }
      const loaded = this.load(command.organizationId, command.transferId, command.expectedVersion);
      if (!loaded.ok) return loaded;
      const received = loaded.value.receive(command.lines, meta.now);
      if (!received.ok) return received;
      const to = this.engine.location(command.organizationId, loaded.value.props.toLocationId);
      if (!to.ok) return to;
      const moved = await this.arrive(
        loaded.value,
        received.value.movements,
        to.value.id,
        this.context('transfer_in', reference, loaded.value.id, null, meta),
      );
      if (!moved.ok) return moved;
      this.save(received.value.transfer);
      return ok({ transfer: this.reload(loaded.value.id), replayed: false, alerts: [] });
    });
  }

  cancel(command: CancelTransferCommand, meta: OperationMeta): AsyncResult<TransferOutcome> {
    return this.db.atomically(async () => {
      const loaded = this.load(command.organizationId, command.transferId, command.expectedVersion);
      if (!loaded.ok) return loaded;
      const cancelled = loaded.value.cancel(command.reason, meta.now);
      if (!cancelled.ok) return cancelled;
      const from = this.engine.location(command.organizationId, loaded.value.props.fromLocationId);
      if (!from.ok) return from;
      const context = this.context(
        'transfer_in',
        { type: 'transfer_cancel', id: loaded.value.id },
        loaded.value.id,
        'Transfer cancelled',
        meta,
      );
      const moved = await this.arrive(
        loaded.value,
        cancelled.value.movements,
        from.value.id,
        context,
      );
      if (!moved.ok) return moved;
      this.save(cancelled.value.transfer);
      return ok({ transfer: this.reload(loaded.value.id), replayed: false, alerts: [] });
    });
  }

  /** Units arrive at `locationId` (the destination, or back at the source); incoming drops either way. */
  private async arrive(
    transfer: Transfer,
    movements: readonly LineMovement[],
    locationId: LocationId,
    context: MovementContext,
  ): Promise<Result<void>> {
    const organizationId = transfer.props.organizationId;
    const location = this.engine.location(organizationId, locationId);
    if (!location.ok) return location;
    const settings = this.engine.settingsOf(organizationId);
    const touched: { facts: VariantFacts; locationId: LocationId }[] = [];
    for (const movement of movements) {
      const facts = await this.engine.resolve(organizationId, {
        variantId: movement.line.variantId,
        productId: null,
      });
      if (!facts.ok) return facts;
      const arrived = this.engine.inflow({
        facts: facts.value,
        location: location.value,
        quantity: movement.quantity,
        value: movement.value,
        unitCost: movement.line.unitCost ?? 0n,
        batchId: movement.line.batchId,
        settings,
        serials: movement.serialNumbers,
        serialMode: 'receive',
        receivedAt: context.now,
        movement: context,
      });
      if (!arrived.ok) return arrived;
      const incoming = this.engine.positionOf(
        facts.value,
        transfer.props.toLocationId,
        context.now,
      );
      this.engine.savePosition(addIncoming(incoming, -movement.quantity, context.now));
      touched.push({ facts: facts.value, locationId });
    }
    this.engine.alertsFor(touched, context.now, false);
    return ok();
  }

  private context(
    type: MovementContext['type'],
    reference: MovementContext['reference'],
    transferId: TransferId,
    reason: string | null,
    meta: OperationMeta,
  ): MovementContext {
    return {
      type,
      reference,
      related: { type: 'transfer', id: transferId },
      reason,
      actorId: meta.actorId,
      now: meta.now,
    };
  }

  private load(
    organizationId: OrganizationId,
    id: TransferId,
    expectedVersion: number | null,
  ): Result<Transfer> {
    const props = this.db.transfers.get(id);
    if (props?.organizationId !== organizationId)
      return err(InventoryErrors.TransferNotFound({ transferId: id }));
    if (expectedVersion !== null && props.version !== expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'transfer',
          expected: expectedVersion,
          actual: props.version,
        }),
      );
    }
    return ok(Transfer.rehydrate(props));
  }

  private save(transfer: Transfer): void {
    const previous = this.db.transfers.get(transfer.id);
    this.db.transfers.set(transfer.id, {
      ...transfer.props,
      version: (previous?.version ?? 0) + 1,
    });
  }

  private reload(id: TransferId): Transfer {
    const props = this.db.transfers.get(id);
    if (props === undefined) throw new Error(`transfer ${id} vanished inside its own transaction`);
    return Transfer.rehydrate(props);
  }

  private nextNumber(organizationId: OrganizationId, now: Date): string {
    const fiscalYear = fiscalYearOf(now);
    const key = `${organizationId}|transfer|${fiscalYear}`;
    const next = (this.db.counters.get(key) ?? 0) + 1;
    this.db.counters.set(key, next);
    return transferNumber(fiscalYear, next);
  }
}

const lineOrder = (a: Transfer['lines'][number], b: Transfer['lines'][number]) =>
  a.variantId !== b.variantId ? (a.variantId < b.variantId ? -1 : 1) : a.lineNo - b.lineNo;

/** Reverses the order of hex ids so the newest-first tiebreaker sorts ascending. */
function invert(id: string): string {
  return [...id]
    .map((c) => (/[0-9a-f]/.test(c) ? (15 - parseInt(c, 16)).toString(16) : c))
    .join('');
}
