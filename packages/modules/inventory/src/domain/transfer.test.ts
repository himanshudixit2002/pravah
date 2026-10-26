import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  BATCH_EARLY,
  FIXTURE_ACTOR,
  FIXTURE_NOW,
  FIXTURE_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  PRODUCT_PHONE,
  PRODUCT_TEA,
  VARIANT_PHONE,
  VARIANT_TEA,
  units,
} from './testing/fixtures';
import { Transfer, type CreateTransferInput } from './transfer';
import { TRANSFER_TRANSITIONS, canTransition, transition } from './transfer-state';
import { TRANSFER_STATUSES, type TransferLineId } from './types';

const lineId = (n: number) =>
  asId<'StockTransferLineId'>(`77777777-0000-4000-8000-00000000000${n}`) as TransferLineId;
const input = (overrides: Partial<CreateTransferInput> = {}): CreateTransferInput => ({
  id: asId<'StockTransferId'>('66666666-0000-4000-8000-000000000001'),
  organizationId: FIXTURE_ORG,
  number: 'TRF/2026-27/0001',
  fromLocationId: LOCATION_MAIN,
  toLocationId: LOCATION_WAREHOUSE,
  notes: '  Restock  ',
  currency: 'INR',
  lines: [
    {
      id: lineId(1),
      variantId: VARIANT_TEA,
      productId: PRODUCT_TEA,
      unit: 'pcs',
      quantity: units(4),
      batchId: null,
      serialNumbers: [],
    },
    {
      id: lineId(2),
      variantId: VARIANT_PHONE,
      productId: PRODUCT_PHONE,
      unit: 'pcs',
      quantity: units(2),
      batchId: null,
      serialNumbers: ['S1', 'S2'],
    },
  ],
  createdBy: FIXTURE_ACTOR,
  now: FIXTURE_NOW,
  ...overrides,
});

const dispatched = () => {
  const created = Transfer.create(input());
  if (!created.ok) throw new Error(created.error.toString());
  const sent = created.value.dispatch(
    new Map([
      [lineId(1), 1001n],
      [lineId(2), 50000n],
    ]),
    FIXTURE_ACTOR,
    FIXTURE_NOW,
  );
  if (!sent.ok) throw new Error(sent.error.toString());
  return sent.value;
};

describe('transfer state machine', () => {
  it('allows exactly the documented transitions', () => {
    const allowed: string[] = [];
    for (const from of TRANSFER_STATUSES) {
      for (const action of ['dispatch', 'receive', 'complete', 'cancel'] as const) {
        if (canTransition(from, action)) allowed.push(`${from}:${action}`);
      }
    }
    expect(allowed).toEqual([
      'draft:dispatch',
      'draft:cancel',
      'dispatched:receive',
      'dispatched:complete',
      'dispatched:cancel',
    ]);
    expect(transition('received', 'cancel').ok).toBe(false);
    expect(TRANSFER_TRANSITIONS.cancelled).toEqual({});
  });
});

describe('Transfer', () => {
  it('creates a draft with numbered, merged lines and trimmed notes', () => {
    const created = Transfer.create(
      input({
        lines: [...input().lines, { ...input().lines[0]!, id: lineId(3), quantity: units(1) }],
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.status).toBe('draft');
    expect(created.value.props.notes).toBe('Restock');
    expect(created.value.lines.map((l) => [l.lineNo, l.quantity])).toEqual([
      [1, units(5)],
      [2, units(2)],
    ]);
  });

  it('validates locations, lines, quantities and serials', () => {
    const same = Transfer.create(input({ toLocationId: LOCATION_MAIN }));
    expect(!same.ok && same.error.code).toBe('INVENTORY_TRANSFER_SAME_LOCATION');
    expect(Transfer.create(input({ lines: [] })).ok).toBe(false);
    const zero = Transfer.create(input({ lines: [{ ...input().lines[0]!, quantity: 0n }] }));
    expect(!zero.ok && zero.error.code).toBe('INVENTORY_INVALID_QUANTITY');
    const serials = Transfer.create(
      input({ lines: [{ ...input().lines[1]!, serialNumbers: ['S1'] }] }),
    );
    expect(!serials.ok && serials.error.code).toBe('INVENTORY_SERIAL_COUNT_MISMATCH');
    expect(Transfer.create(input({ notes: 'x'.repeat(1001) })).ok).toBe(false);
  });

  it('records dispatch costs once', () => {
    const transfer = dispatched();
    expect(transfer.status).toBe('dispatched');
    expect(transfer.lines[0]).toMatchObject({ value: 1001n, unitCost: 250n });
    expect(transfer.props.dispatchedBy).toBe(FIXTURE_ACTOR);
    const again = transfer.dispatch(new Map(), null, FIXTURE_NOW);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    const created = Transfer.create(input());
    if (!created.ok) return;
    const missing = created.value.dispatch(new Map([[lineId(1), 1n]]), null, FIXTURE_NOW);
    expect(!missing.ok && missing.error.code).toBe('UNEXPECTED');
  });

  it('receives in parts, value in proportion, and completes on the last unit', () => {
    const transfer = dispatched();
    const part = transfer.receive(
      [{ lineId: lineId(1), quantity: units(3), serialNumbers: [] }],
      FIXTURE_NOW,
    );
    expect(part.ok).toBe(true);
    if (!part.ok) return;
    expect(part.value.transfer.status).toBe('dispatched');
    expect(part.value.transfer.isPartiallyReceived).toBe(true);
    expect(part.value.movements[0]).toMatchObject({ quantity: units(3), value: 751n });
    const rest = part.value.transfer.receive(null, FIXTURE_NOW);
    expect(rest.ok).toBe(true);
    if (!rest.ok) return;
    expect(rest.value.transfer.status).toBe('received');
    expect(rest.value.transfer.props.receivedAt).toEqual(FIXTURE_NOW);
    const teaBack = rest.value.movements.find((m) => m.line.id === lineId(1));
    expect((teaBack?.value ?? 0n) + 751n).toBe(1001n);
    expect(rest.value.movements.find((m) => m.line.id === lineId(2))?.serialNumbers).toEqual([
      'S1',
      'S2',
    ]);
  });

  it('refuses over-receipt, unknown lines and wrong serials', () => {
    const transfer = dispatched();
    const over = transfer.receive(
      [{ lineId: lineId(1), quantity: units(5), serialNumbers: [] }],
      FIXTURE_NOW,
    );
    expect(!over.ok && over.error.code).toBe('INVENTORY_TRANSFER_OVER_RECEIPT');
    const unknown = transfer.receive(
      [{ lineId: lineId(9), quantity: units(1), serialNumbers: [] }],
      FIXTURE_NOW,
    );
    expect(!unknown.ok && unknown.error.code).toBe('INVENTORY_TRANSFER_LINE_NOT_FOUND');
    const partialNoSerial = transfer.receive(
      [{ lineId: lineId(2), quantity: units(1), serialNumbers: [] }],
      FIXTURE_NOW,
    );
    expect(!partialNoSerial.ok && partialNoSerial.error.code).toBe(
      'INVENTORY_SERIAL_COUNT_MISMATCH',
    );
    const foreign = transfer.receive(
      [{ lineId: lineId(2), quantity: units(1), serialNumbers: ['S9'] }],
      FIXTURE_NOW,
    );
    expect(!foreign.ok && foreign.error.code).toBe('INVENTORY_SERIAL_UNAVAILABLE');
    const serialOnPlain = transfer.receive(
      [{ lineId: lineId(1), quantity: units(1), serialNumbers: ['X'] }],
      FIXTURE_NOW,
    );
    expect(serialOnPlain.ok).toBe(false);
    expect(transfer.receive([], FIXTURE_NOW).ok).toBe(false);
    const draft = Transfer.create(input());
    expect(draft.ok && draft.value.receive(null, FIXTURE_NOW).ok).toBe(false);
  });

  it('cancels a draft without stock effects and a dispatched transfer by recalling the rest', () => {
    const draft = Transfer.create(input());
    if (!draft.ok) return;
    const cancelled = draft.value.cancel('  changed plans ', FIXTURE_NOW);
    expect(cancelled.ok && cancelled.value.movements).toEqual([]);
    expect(cancelled.ok && cancelled.value.transfer.props.cancelReason).toBe('changed plans');
    const partly = dispatched().receive(
      [{ lineId: lineId(2), quantity: units(1), serialNumbers: ['S2'] }],
      FIXTURE_NOW,
    );
    if (!partly.ok) return;
    const recalled = partly.value.transfer.cancel(null, FIXTURE_NOW);
    expect(recalled.ok).toBe(true);
    if (!recalled.ok) return;
    expect(recalled.value.transfer.status).toBe('cancelled');
    expect(recalled.value.movements.map((m) => [m.line.id, m.quantity, m.serialNumbers])).toEqual([
      [lineId(1), units(4), []],
      [lineId(2), units(1), ['S1']],
    ]);
    expect(recalled.value.transfer.cancel(null, FIXTURE_NOW).ok).toBe(false);
  });

  it('keeps one batch per line', () => {
    const created = Transfer.create(
      input({ lines: [{ ...input().lines[0]!, batchId: BATCH_EARLY }, input().lines[0]!] }),
    );
    expect(created.ok && created.value.lines).toHaveLength(2);
    expect(Transfer.outstandingOf(dispatched().lines[0]!)).toBe(units(4));
  });
});
