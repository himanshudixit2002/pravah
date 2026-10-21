import { describe, expect, it, vi } from 'vitest';
import { DataTable, createDataTableColumns } from '../components/data-table';
import { renderWithProviders, screen, within } from './test-utils';

interface Invoice {
  id: string;
  number: string;
  customer: string;
  total: number;
}

const col = createDataTableColumns<Invoice>();
const columns = col.columns([
  col.accessor('number', { header: 'Number' }),
  col.accessor('customer', { header: 'Customer' }),
  col.accessor('total', { header: 'Total', cell: (info) => `₹${info.getValue()}` }),
]);

const data: Invoice[] = [
  { id: '1', number: 'INV-003', customer: 'Zara', total: 300 },
  { id: '2', number: 'INV-001', customer: 'Amit', total: 100 },
  { id: '3', number: 'INV-002', customer: 'Meera', total: 200 },
];

function bodyRows() {
  const [, body] = screen.getAllByRole('rowgroup');
  return within(body!).getAllByRole('row');
}

describe('DataTable', () => {
  it('renders rows and sorts by a column', async () => {
    const { user } = renderWithProviders(
      <DataTable columns={columns} data={data} getRowId={(row) => row.id} />,
    );
    expect(bodyRows()).toHaveLength(3);
    expect(bodyRows()[0]).toHaveTextContent('INV-003');
    const numberHeader = screen.getAllByRole('columnheader')[0]!;
    await user.click(within(numberHeader).getByRole('button', { name: 'Sort ascending' }));
    expect(bodyRows()[0]).toHaveTextContent('INV-001');
    expect(numberHeader).toHaveAttribute('aria-sort', 'ascending');
    await user.click(within(numberHeader).getByRole('button', { name: 'Sort descending' }));
    expect(bodyRows()[0]).toHaveTextContent('INV-003');
    expect(numberHeader).toHaveAttribute('aria-sort', 'descending');
  });

  it('selects rows with checkboxes and reports selection', async () => {
    const onRowSelectionChange = vi.fn();
    const { user } = renderWithProviders(
      <DataTable
        columns={columns}
        data={data}
        getRowId={(row) => row.id}
        enableRowSelection
        onRowSelectionChange={onRowSelectionChange}
      />,
    );
    const rowBoxes = screen.getAllByRole('checkbox', { name: 'Select row' });
    await user.click(rowBoxes[1]!);
    expect(onRowSelectionChange).toHaveBeenCalled();
    expect(bodyRows()[1]).toHaveAttribute('data-state', 'selected');
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByText('3 selected')).toBeInTheDocument();
  });

  it('shows the empty state', () => {
    renderWithProviders(
      <DataTable columns={columns} data={[]} labels={{ empty: 'No invoices' }} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('No invoices');
  });

  it('shows skeleton rows while loading and an error state with retry', async () => {
    const onRetry = vi.fn();
    const { rerender, user } = renderWithProviders(
      <DataTable columns={columns} data={[]} loading loadingRows={4} />,
    );
    expect(bodyRows()).toHaveLength(4);
    rerender(<DataTable columns={columns} data={[]} error="Network down" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Network down');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('hides a column from the view options menu', async () => {
    const { user } = renderWithProviders(
      <DataTable columns={columns} data={data} showColumnToggle />,
    );
    await user.click(screen.getByRole('button', { name: 'Toggle columns' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Customer' }));
    expect(screen.queryByRole('columnheader', { name: /Customer/ })).not.toBeInTheDocument();
  });
});
