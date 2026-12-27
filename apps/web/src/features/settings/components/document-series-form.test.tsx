import { defaultDocumentSeries } from '@pravah/organizations';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { DocumentSeriesForm, type DocumentSeriesFormProps } from './document-series-form';

function setup() {
  const onSave = vi.fn<DocumentSeriesFormProps['onSave']>(async (documentSeries) => ({
    ok: true as const,
    data: { documentSeries },
  }));
  renderWithIntl(
    <DocumentSeriesForm value={defaultDocumentSeries()} fiscalYear="2026-27" onSave={onSave} />,
  );
  return { onSave, user: userEvent.setup() };
}

const invoiceRow = () => within(screen.getByRole('group', { name: 'Invoices' }));

describe('DocumentSeriesForm', () => {
  it('previews the next number in the current fiscal year', () => {
    setup();
    expect(invoiceRow().getByText('INV/2026-27/0001')).toBeInTheDocument();
  });

  it('updates the preview as the prefix changes and saves it in capitals', async () => {
    const { onSave, user } = setup();
    const prefix = invoiceRow().getByLabelText('Prefix');
    await user.clear(prefix);
    await user.type(prefix, 'sale');
    expect(invoiceRow().getByText('SALE/2026-27/0001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0].invoice).toEqual({
      prefix: 'SALE',
      padding: 4,
      resetYearly: true,
    });
  });

  it('refuses a prefix another series already uses', async () => {
    const { onSave, user } = setup();
    const prefix = invoiceRow().getByLabelText('Prefix');
    await user.clear(prefix);
    await user.type(prefix, 'QTN');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Another document already uses this prefix.'),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});
