import type { TransferDto } from '@pravah/inventory';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/features/catalog/shared/test-utils';
import { TransferPanel } from './transfer-panel';
import { receiptLines, stepStates, transferActions } from './transfer-steps';

const actions = vi.hoisted(() => ({
  dispatchTransferAction: vi.fn(),
  receiveTransferAction: vi.fn(),
  cancelTransferAction: vi.fn(),
}));
vi.mock('../server/actions', () => actions);

const MAIN = '10000000-0000-4000-8000-000000000001';
const WAREHOUSE = '10000000-0000-4000-8000-000000000002';
const TEA = '20000000-0000-4000-8000-000000000001';
const RICE = '20000000-0000-4000-8000-000000000002';
const money = (amount: string) => ({ amount, currency: 'INR' });

function line(id: string, variantId: string, quantity: string, received: string) {
  const outstanding = String(Number(quantity) - Number(received));
  return {
    id,
    lineNo: 1,
    variantId,
    productId: variantId,
    unit: 'pcs',
    quantity,
    received,
    outstanding,
    batchId: null,
    serialNumbers: [],
    receivedSerials: [],
    unitCost: money('1000'),
    value: money('10000'),
    valueReceived: money('0'),
  };
}

const draft: TransferDto = {
  id: '30000000-0000-4000-8000-000000000001',
  number: 'TRF/2026-27/7',
  fromLocationId: MAIN,
  toLocationId: WAREHOUSE,
  status: 'draft',
  isPartiallyReceived: false,
  notes: null,
  lines: [
    line('40000000-0000-4000-8000-000000000001', TEA, '10', '0'),
    line('40000000-0000-4000-8000-000000000002', RICE, '5', '0'),
  ],
  dispatchedAt: null,
  dispatchedBy: null,
  receivedAt: null,
  cancelledAt: null,
  cancelReason: null,
  version: 1,
  createdAt: '2026-10-20T05:00:00.000Z',
  updatedAt: '2026-10-20T05:00:00.000Z',
};

const inTransit: TransferDto = {
  ...draft,
  status: 'dispatched',
  isPartiallyReceived: true,
  dispatchedAt: '2026-10-21T05:00:00.000Z',
  lines: [
    line('40000000-0000-4000-8000-000000000001', TEA, '10', '4'),
    line('40000000-0000-4000-8000-000000000002', RICE, '5', '0'),
  ],
  version: 3,
};

const locations = [
  { id: MAIN, name: 'Main store' },
  { id: WAREHOUSE, name: 'Warehouse' },
];
const names = {
  [TEA]: { name: 'Assam tea 250 g', sku: 'TEA-250', unit: 'pcs' },
  [RICE]: { name: 'Basmati rice 1 kg', sku: 'RICE-1KG', unit: 'pcs' },
};

function renderPanel(transfer: TransferDto, canTransfer = true) {
  return renderWithProviders(
    <TransferPanel
      orgSlug="acme"
      transfer={transfer}
      locations={locations}
      names={names}
      canTransfer={canTransfer}
      timeZone="Asia/Kolkata"
    />,
  );
}

function steps() {
  return within(screen.getByRole('list', { name: /^Step / })).getAllByRole('listitem');
}

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

describe('TransferPanel stepper', () => {
  it('shows a draft as created, with dispatch and cancel', () => {
    renderPanel(draft);
    const [created, transit, received] = steps();
    expect(created).toHaveAttribute('aria-current', 'step');
    expect(created).toHaveTextContent('Current step');
    expect(transit).toHaveTextContent('In transit');
    expect(transit).not.toHaveAttribute('aria-current');
    expect(received).not.toHaveTextContent('Completed');
    expect(screen.getByRole('button', { name: 'Dispatch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel transfer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
  });

  it('receives part of what is in transit and refuses more than is outstanding', async () => {
    const user = userEvent.setup({ delay: null });
    actions.receiveTransferAction.mockResolvedValue({ ok: true, data: { ...inTransit, version: 4 } });
    renderPanel(inTransit);

    const [created, transit] = steps();
    expect(created).toHaveTextContent('Completed');
    expect(transit).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Partly received')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Receive' }));
    const tea = screen.getByRole('textbox', { name: 'Quantity of Assam tea 250 g to receive' });
    const rice = screen.getByRole('textbox', { name: 'Quantity of Basmati rice 1 kg to receive' });
    expect(tea).toHaveValue('6');
    expect(rice).toHaveValue('5');

    await user.clear(tea);
    await user.type(tea, '7');
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cannot receive more than is still in transit.');
    expect(actions.receiveTransferAction).not.toHaveBeenCalled();

    await user.clear(tea);
    await user.type(tea, '2.5');
    await user.clear(rice);
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));

    await waitFor(() => expect(actions.receiveTransferAction).toHaveBeenCalledTimes(1));
    expect(actions.receiveTransferAction.mock.calls[0]?.[0]).toMatchObject({
      orgSlug: 'acme',
      transferId: inTransit.id,
      expectedVersion: 3,
      lines: [{ lineId: '40000000-0000-4000-8000-000000000001', quantity: '2.5' }],
    });
  });

  it('shows a received transfer as complete with nothing left to do', () => {
    renderPanel({ ...inTransit, status: 'received', isPartiallyReceived: false, receivedAt: '2026-10-22T05:00:00.000Z' });
    expect(steps().map((step) => step.textContent)).toEqual([
      expect.stringContaining('Completed'),
      expect.stringContaining('Completed'),
      expect.stringContaining('Completed'),
    ]);
    expect(screen.queryByRole('button', { name: /Dispatch|Receive|Cancel transfer/ })).not.toBeInTheDocument();
  });

  it('marks the receipt step cancelled when a dispatched transfer was cancelled', () => {
    renderPanel({ ...inTransit, status: 'cancelled', cancelledAt: '2026-10-22T05:00:00.000Z', cancelReason: 'Truck broke down' });
    const [, transit, received] = steps();
    expect(transit).toHaveTextContent('Completed');
    expect(received).toHaveTextContent('Cancelled');
    expect(screen.getByText('Cancelled: Truck broke down')).toBeInTheDocument();
  });

  it('offers no actions to members who may not transfer stock', () => {
    renderPanel(draft, false);
    expect(screen.queryByRole('button', { name: 'Dispatch' })).not.toBeInTheDocument();
  });
});

describe('transfer steps model', () => {
  it('maps every state to step states and actions', () => {
    expect(stepStates(draft)).toEqual({ created: 'current', inTransit: 'upcoming', received: 'upcoming' });
    expect(stepStates({ ...draft, status: 'cancelled' })).toEqual({
      created: 'complete',
      inTransit: 'error',
      received: 'upcoming',
    });
    expect(transferActions(inTransit, true)).toEqual({ dispatch: false, receive: true, cancel: true });
    expect(transferActions({ ...draft, status: 'received' }, true)).toEqual({
      dispatch: false,
      receive: false,
      cancel: false,
    });
  });

  it('builds a receipt from typed quantities', () => {
    expect(receiptLines(inTransit, {})).toEqual({ ok: false, code: 'NOTHING_TO_RECEIVE', lineId: null });
    expect(receiptLines(inTransit, { '40000000-0000-4000-8000-000000000002': 'abc' })).toMatchObject({
      ok: false,
      code: 'INVALID_QUANTITY',
    });
    expect(
      receiptLines(inTransit, {
        '40000000-0000-4000-8000-000000000001': '6',
        '40000000-0000-4000-8000-000000000002': '0',
      }),
    ).toEqual({ ok: true, lines: [{ lineId: '40000000-0000-4000-8000-000000000001', quantity: '6' }] });
  });
});
