import type { ImportPreviewDto } from '@pravah/catalog';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../shared/test-utils';
import { ImportPreview } from './import-preview';
import { csvField, importTemplate } from './template';

const preview: ImportPreviewDto = {
  mode: 'preview',
  totalRows: 3,
  creates: 1,
  updates: 1,
  errors: 1,
  committed: false,
  columns: [],
  rows: [
    { rowNumber: 2, sku: 'TEA-250', action: 'create', productId: null, variantId: null, issues: [] },
    {
      rowNumber: 3,
      sku: 'TEA-500',
      action: 'update',
      productId: '11111111-1111-4111-8111-111111111111',
      variantId: '22222222-2222-4222-8222-222222222222',
      issues: [],
    },
    {
      rowNumber: 4,
      sku: 'TEA-1KG',
      action: 'error',
      productId: null,
      variantId: null,
      issues: [
        { rowNumber: 4, column: 'category', code: 'UNKNOWN_CATEGORY', message: 'Unknown category' },
        { rowNumber: 4, column: 'selling_price', code: 'CATALOG_SELLING_ABOVE_MRP', message: 'above' },
      ],
    },
  ],
};

describe('ImportPreview', () => {
  it('shows the counts and, first, only the rows with errors with translated issues', () => {
    renderWithProviders(<ImportPreview preview={preview} />);

    // a stat card holds its label in a header row and its value below it
    const stat = (label: string) => screen.getByText(label).parentElement?.parentElement;
    expect(stat('Rows')).toHaveTextContent('3');
    expect(stat('New')).toHaveTextContent('1');
    expect(stat('Updates')).toHaveTextContent('1');
    expect(stat('Errors')).toHaveTextContent('1');

    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('TEA-1KG');
    expect(rows[0]).toHaveTextContent('category: This category does not exist yet.');
    expect(rows[0]).toHaveTextContent('selling_price: The selling price cannot be more than the MRP.');
  });

  it('shows every row once the error filter is off', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ImportPreview preview={preview} />);

    await user.click(screen.getByRole('switch', { name: 'Only rows with errors' }));

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[2]?.textContent)).toEqual([
      'Create',
      'Update',
      'Error',
    ]);
  });

  it('has no filter switch when every row is valid', () => {
    renderWithProviders(
      <ImportPreview preview={{ ...preview, errors: 0, rows: preview.rows.slice(0, 2) }} />,
    );
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });
});

describe('import template', () => {
  it('writes the header and a sample row the importer accepts', () => {
    const csv = importTemplate(
      [
        { key: 'sku', required: true },
        { key: 'name', required: true },
        { key: 'selling_price', required: true },
        { key: 'description', required: false },
        { key: 'tags', required: false },
      ],
      { name: 'Assam tea 250 g', description: 'Strong, malty "black" tea' },
    );
    expect(csv).toBe(
      'sku,name,selling_price,description,tags\r\nTEA-250,Assam tea 250 g,120,"Strong, malty ""black"" tea",tea|assam\r\n',
    );
  });

  it('quotes only fields that need it', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('line\nbreak')).toBe('"line\nbreak"');
  });
});
