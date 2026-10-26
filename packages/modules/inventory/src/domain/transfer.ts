import {
  CommonErrors,
  err,
  ok,
  type CurrencyCode,
  type OrganizationId,
  type Result,
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { validateQuantity } from './quantity';
import { shareOf, unitCostOf } from './scaled';
import { normalizeSerials } from './serial';
import { transition } from './transfer-state';
import {
  INVENTORY_LIMITS,
  type BatchId,
  type LocationId,
  type ProductId,
  type TransferId,
  type TransferLineId,
  type TransferStatus,
  type VariantId,
} from './types';

export interface TransferLine {
  readonly id: TransferLineId;
  readonly lineNo: number;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  readonly received: bigint;
  /** A transfer line moves one batch, or unbatched stock when null. */
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
  readonly receivedSerials: readonly string[];
  /** Set at dispatch: the cost the units left the source with, and how much of it has arrived. */
  readonly unitCost: bigint | null;
  readonly value: bigint;
  readonly valueReceived: bigint;
}

export interface TransferProps {
  readonly id: TransferId;
  readonly organizationId: OrganizationId;
  /** Gapless `TRF/<fiscal year>/<n>` number, assigned at creation. */
  readonly number: string;
  readonly fromLocationId: LocationId;
  readonly toLocationId: LocationId;
  readonly status: TransferStatus;
  readonly notes: string | null;
  readonly currency: CurrencyCode;
  readonly lines: readonly TransferLine[];
  readonly dispatchedAt: Date | null;
  readonly dispatchedBy: UserId | null;
  readonly receivedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface TransferLineDraft {
  readonly id: TransferLineId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
}

export interface CreateTransferInput {
  readonly id: TransferId;
  readonly organizationId: OrganizationId;
  readonly number: string;
  readonly fromLocationId: LocationId;
  readonly toLocationId: LocationId;
  readonly notes: string | null;
  readonly currency: CurrencyCode;
  readonly lines: readonly TransferLineDraft[];
  readonly createdBy: UserId | null;
  readonly now: Date;
}

export interface ReceiveRequest {
  readonly lineId: TransferLineId;
  readonly quantity: bigint;
  readonly serialNumbers: readonly string[];
}

/** Units of one line that arrive (receipt) or go back to the source (cancellation). */
export interface LineMovement {
  readonly line: TransferLine;
  readonly quantity: bigint;
  readonly value: bigint;
  readonly serialNumbers: readonly string[];
}

const lineKey = (variantId: VariantId, batchId: BatchId | null) => `${variantId}|${batchId ?? '-'}`;

/** Lines of the same variant and batch are one line: quantities add up, serials concatenate. */
export function mergeTransferLines(
  drafts: readonly TransferLineDraft[],
): Result<TransferLineDraft[]> {
  const merged = new Map<string, TransferLineDraft>();
  for (const draft of drafts) {
    const key = lineKey(draft.variantId, draft.batchId);
    const existing = merged.get(key);
    merged.set(
      key,
      existing === undefined
        ? draft
        : {
            ...existing,
            quantity: existing.quantity + draft.quantity,
            serialNumbers: [...existing.serialNumbers, ...draft.serialNumbers],
          },
    );
  }
  const lines: TransferLineDraft[] = [];
  for (const draft of merged.values()) {
    const quantity = validateQuantity(draft.quantity);
    if (!quantity.ok) return quantity;
    const serials = normalizeSerials(draft.serialNumbers, draft.quantity);
    if (!serials.ok) return serials;
    lines.push({ ...draft, serialNumbers: serials.value });
  }
  return ok(lines);
}

/** Stock moving between two locations of one organization: draft → dispatched → received. */
export class Transfer {
  private constructor(readonly props: TransferProps) {}

  static create(input: CreateTransferInput): Result<Transfer> {
    if (input.fromLocationId === input.toLocationId) {
      return err(InventoryErrors.TransferSameLocation({ locationId: input.fromLocationId }));
    }
    if (input.lines.length === 0 || input.lines.length > INVENTORY_LIMITS.maxLines) {
      return err(CommonErrors.ValidationFailed({ field: 'lines', count: input.lines.length }));
    }
    const notes = input.notes?.trim() ?? null;
    if (notes !== null && notes.length > INVENTORY_LIMITS.maxNotesLength) {
      return err(CommonErrors.ValidationFailed({ field: 'notes' }));
    }
    const merged = mergeTransferLines(input.lines);
    if (!merged.ok) return merged;
    return ok(
      new Transfer({
        id: input.id,
        organizationId: input.organizationId,
        number: input.number,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        status: 'draft',
        notes: notes === '' ? null : notes,
        currency: input.currency,
        lines: merged.value.map((draft, index) => ({
          ...draft,
          lineNo: index + 1,
          received: 0n,
          receivedSerials: [],
          unitCost: null,
          value: 0n,
          valueReceived: 0n,
        })),
        dispatchedAt: null,
        dispatchedBy: null,
        receivedAt: null,
        cancelledAt: null,
        cancelReason: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.createdBy,
      }),
    );
  }

  static rehydrate(props: TransferProps): Transfer {
    return new Transfer(props);
  }

  get id(): TransferId {
    return this.props.id;
  }

  get status(): TransferStatus {
    return this.props.status;
  }

  get lines(): readonly TransferLine[] {
    return this.props.lines;
  }

  static outstandingOf(line: TransferLine): bigint {
    return line.quantity - line.received;
  }

  /** Dispatched with some, but not all, units received. */
  get isPartiallyReceived(): boolean {
    return (
      this.props.status === 'dispatched' &&
      this.props.lines.some((l) => l.received > 0n) &&
      this.props.lines.some((l) => Transfer.outstandingOf(l) > 0n)
    );
  }

  /** Records the cost each line left the source with (computed under the stock lock). */
  dispatch(
    costs: ReadonlyMap<TransferLineId, bigint>,
    by: UserId | null,
    at: Date,
  ): Result<Transfer> {
    const to = transition(this.props.status, 'dispatch');
    if (!to.ok) return to;
    const lines: TransferLine[] = [];
    for (const line of this.props.lines) {
      const cost = costs.get(line.id);
      if (cost === undefined) {
        return err(CommonErrors.Unexpected({ reason: 'missing dispatch cost', lineId: line.id }));
      }
      lines.push({ ...line, value: cost, unitCost: unitCostOf(cost, line.quantity) });
    }
    return ok(
      this.with({ status: to.value, lines, dispatchedAt: at, dispatchedBy: by, updatedAt: at }),
    );
  }

  /**
   * Receives units at the destination. `null` receives everything still in transit. Each line's
   * value arrives in proportion, the last receipt taking the remainder, so no paisa is lost.
   */
  receive(
    requests: readonly ReceiveRequest[] | null,
    at: Date,
  ): Result<{ transfer: Transfer; movements: LineMovement[] }> {
    const allowed = transition(this.props.status, 'receive');
    if (!allowed.ok) return allowed;
    const wanted = this.receiptPlan(requests);
    if (!wanted.ok) return wanted;
    const movements: LineMovement[] = [];
    const lines: TransferLine[] = [];
    for (const line of this.props.lines) {
      const request = wanted.value.get(line.id);
      if (request === undefined) {
        lines.push(line);
        continue;
      }
      const serials = Transfer.receivedSerials(line, request.quantity, request.serials);
      if (!serials.ok) return serials;
      const outstanding = Transfer.outstandingOf(line);
      const value = shareOf(line.value - line.valueReceived, request.quantity, outstanding);
      movements.push({ line, quantity: request.quantity, value, serialNumbers: serials.value });
      lines.push({
        ...line,
        received: line.received + request.quantity,
        valueReceived: line.valueReceived + value,
        receivedSerials: [...line.receivedSerials, ...serials.value],
      });
    }
    const complete = lines.every((l) => Transfer.outstandingOf(l) === 0n);
    return ok({
      transfer: this.with({
        status: complete ? 'received' : 'dispatched',
        lines,
        receivedAt: complete ? at : null,
        updatedAt: at,
      }),
      movements,
    });
  }

  /** Cancels; a dispatched transfer returns what is still in transit to the source. */
  cancel(
    reason: string | null,
    at: Date,
  ): Result<{ transfer: Transfer; movements: LineMovement[] }> {
    const to = transition(this.props.status, 'cancel');
    if (!to.ok) return to;
    const movements: LineMovement[] =
      this.props.status === 'draft'
        ? []
        : this.props.lines
            .filter((line) => Transfer.outstandingOf(line) > 0n)
            .map((line) => ({
              line,
              quantity: Transfer.outstandingOf(line),
              value: line.value - line.valueReceived,
              serialNumbers: line.serialNumbers.filter((s) => !line.receivedSerials.includes(s)),
            }));
    const trimmed = reason?.trim() ?? null;
    return ok({
      transfer: this.with({
        status: to.value,
        cancelledAt: at,
        cancelReason: trimmed === '' ? null : trimmed,
        updatedAt: at,
      }),
      movements,
    });
  }

  private receiptPlan(
    requests: readonly ReceiveRequest[] | null,
  ): Result<Map<TransferLineId, { quantity: bigint; serials: readonly string[] }>> {
    const plan = new Map<TransferLineId, { quantity: bigint; serials: readonly string[] }>();
    if (requests === null) {
      for (const line of this.props.lines) {
        const outstanding = Transfer.outstandingOf(line);
        if (outstanding > 0n) plan.set(line.id, { quantity: outstanding, serials: [] });
      }
      return ok(plan);
    }
    if (requests.length === 0 || requests.length > INVENTORY_LIMITS.maxLines) {
      return err(CommonErrors.ValidationFailed({ field: 'lines', count: requests.length }));
    }
    for (const request of requests) {
      const line = this.props.lines.find((l) => l.id === request.lineId);
      if (line === undefined) {
        return err(InventoryErrors.TransferLineNotFound({ lineId: request.lineId }));
      }
      const quantity = validateQuantity(request.quantity);
      if (!quantity.ok) return quantity;
      const previous = plan.get(line.id);
      const total = (previous?.quantity ?? 0n) + request.quantity;
      if (total > Transfer.outstandingOf(line)) {
        return err(
          InventoryErrors.TransferOverReceipt({
            lineId: line.id,
            outstanding: Transfer.outstandingOf(line).toString(),
            requested: total.toString(),
          }),
        );
      }
      plan.set(line.id, {
        quantity: total,
        serials: [...(previous?.serials ?? []), ...request.serialNumbers],
      });
    }
    return ok(plan);
  }

  /**
   * A line that travelled with serial numbers must say which units arrived; receiving everything
   * that is left implies the remaining serials.
   */
  private static receivedSerials(
    line: TransferLine,
    quantity: bigint,
    given: readonly string[],
  ): Result<string[]> {
    if (line.serialNumbers.length === 0) {
      return given.length === 0
        ? ok([])
        : err(InventoryErrors.SerialUnavailable({ lineId: line.id, reason: 'no serials' }));
    }
    const remaining = line.serialNumbers.filter((s) => !line.receivedSerials.includes(s));
    const serials =
      given.length === 0 && quantity === Transfer.outstandingOf(line) ? remaining : given;
    if (serials.length === 0) {
      return err(
        InventoryErrors.SerialCountMismatch({ lineId: line.id, quantity: quantity.toString() }),
      );
    }
    const normalized = normalizeSerials(serials, quantity);
    if (!normalized.ok) return normalized;
    const foreign = normalized.value.find((s) => !remaining.includes(s));
    if (foreign !== undefined) {
      return err(InventoryErrors.SerialUnavailable({ serial: foreign, lineId: line.id }));
    }
    return ok(normalized.value);
  }

  private with(patch: Partial<TransferProps>): Transfer {
    return new Transfer({ ...this.props, ...patch });
  }
}
