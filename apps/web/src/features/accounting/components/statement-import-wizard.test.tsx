import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '../shared/test-utils';
import { StatementImportWizard } from './statement-import-wizard';

const importBankStatement = vi.fn();
vi.mock('../server/actions/banking', () => ({
  importBankStatement: (payload: unknown) => importBankStatement(payload),
}));

const BANK = '00000000-0000-4000-8000-0000000000b1';

function renderWizard() {
  return renderWithIntl(
    <StatementImportWizard
      orgSlug="chai-point"
      bankAccounts={[{ id: BANK, name: 'HDFC Current' }]}
      defaultBankAccountId={BANK}
    />,
  );
}

type User = ReturnType<typeof renderWizard>['user'];

async function upload(user: User, name: string, content: string) {
  const file = new File([content], name, { type: 'text/csv' });
  await user.upload(screen.getByLabelText('Browse statement file'), file);
  await screen.findByRole('heading', { name: 'Match the columns' });
}

function mappingSelect(label: string) {
  return screen.getByRole('combobox', { name: label });
}

async function choose(user: User, label: string, option: string) {
  await user.click(mappingSelect(label));
  await user.click(await screen.findByRole('option', { name: option }));
}

const HDFC_CSV = [
  'Txn Date,Description,Withdrawal Amt,Deposit Amt,Closing Balance',
  '01/10/2026,UPI-SWIGGY,450.00,,9550.00',
  '02/10/2026,NEFT-ASHA TRADERS,,12000.00,21550.00',
].join('\n');

describe('StatementImportWizard column mapping', { timeout: 20_000 }, () => {
  beforeEach(() => importBankStatement.mockReset());

  it("preselects the columns it recognises from the bank's header names", async () => {
    const { user } = renderWizard();
    await upload(user, 'hdfc.csv', HDFC_CSV);
    expect(mappingSelect('Transaction date')).toHaveTextContent('Txn Date');
    expect(mappingSelect('Narration')).toHaveTextContent('Description');
    expect(mappingSelect('Money out (debit)')).toHaveTextContent('Withdrawal Amt');
    expect(mappingSelect('Money in (credit)')).toHaveTextContent('Deposit Amt');
    expect(mappingSelect('Running balance')).toHaveTextContent('Closing Balance');
    expect(mappingSelect('Signed amount')).toHaveTextContent('Not in this file');
    expect(screen.getByTestId('samples-date')).toHaveTextContent('01/10/2026 · 02/10/2026');
    expect(screen.getByText('hdfc.csv · 2 rows')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview import' })).toBeEnabled();
  });

  it('blocks the preview until the required columns are mapped', async () => {
    const { user } = renderWizard();
    await upload(user, 'hdfc.csv', HDFC_CSV);
    await choose(user, 'Transaction date', 'Not in this file');
    expect(screen.getByText('Choose the column with the transaction date.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview import' })).toBeDisabled();

    await choose(user, 'Transaction date', 'Description');
    expect(screen.getByText('Each file column can be used only once.')).toBeInTheDocument();
    await choose(user, 'Transaction date', 'Txn Date');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the explicit mapping for unfamiliar headers, then commits the new lines', async () => {
    const csv = ['When,What,Value', '2026-10-05,Rent,-25000', '2026-10-06,Sale,1200'].join('\n');
    importBankStatement
      .mockResolvedValueOnce({
        ok: true,
        data: {
          mode: 'preview',
          rows: [
            {
              txnDate: '2026-10-05',
              narration: 'Rent',
              debit: { amount: '2500000', currency: 'INR' },
              credit: { amount: '0', currency: 'INR' },
              balance: null,
              fingerprint: 'a',
              isDuplicate: false,
            },
            {
              txnDate: '2026-10-06',
              narration: 'Sale',
              debit: { amount: '0', currency: 'INR' },
              credit: { amount: '120000', currency: 'INR' },
              balance: null,
              fingerprint: 'b',
              isDuplicate: true,
            },
          ],
          newRows: 1,
          duplicateRows: 1,
          import: null,
          lines: [],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { mode: 'commit', rows: [], newRows: 1, duplicateRows: 1, import: null, lines: [] },
      });
    const { user } = renderWizard();
    await upload(user, 'export.csv', csv);
    expect(screen.getByText('Choose the column with the transaction date.')).toBeInTheDocument();
    expect(
      screen.getByText('Choose the money in and out columns, or one signed amount column.'),
    ).toBeInTheDocument();

    await choose(user, 'Transaction date', 'When');
    await choose(user, 'Narration', 'What');
    await choose(user, 'Signed amount', 'Value');
    expect(screen.getByTestId('samples-amount')).toHaveTextContent('-25000 · 1200');
    await user.click(screen.getByRole('button', { name: 'Preview import' }));

    await screen.findByRole('heading', { name: 'Check the lines' }, { timeout: 5000 });
    expect(importBankStatement).toHaveBeenLastCalledWith({
      orgSlug: 'chai-point',
      input: {
        bankAccountId: BANK,
        format: 'csv',
        content: csv,
        columns: { date: 'When', narration: 'What', amount: 'Value' },
        mode: 'preview',
      },
    });
    expect(screen.getByText('1 new line · 1 already imported')).toBeInTheDocument();
    expect(screen.getByText('Already imported')).toBeInTheDocument();

    const commit = screen.getByRole('button', { name: 'Import 1 line' });
    // The preview's transition settles just after its result renders; the button is busy until then.
    await waitFor(() => expect(commit).toBeEnabled());
    await user.click(commit);
    expect(await screen.findByText('1 line imported', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(importBankStatement).toHaveBeenLastCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ mode: 'commit' }) }),
    );
    expect(screen.getByRole('link', { name: 'Match lines now' })).toHaveAttribute(
      'href',
      `/app/chai-point/accounting/banking/${BANK}/reconcile`,
    );
  });
});
