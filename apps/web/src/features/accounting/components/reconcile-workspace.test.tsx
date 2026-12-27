import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountOption, generalLedger, inr, ledgerEntry, statementLine } from '../shared/fixtures';
import { renderWithIntl } from '../shared/test-utils';
import { ReconcileWorkspace } from './reconcile-workspace';

const matchStatementLine = vi.fn();
const autoCategorize = vi.fn();
const reconcile = vi.fn();
vi.mock('../server/actions/banking', () => ({
  matchStatementLine: (payload: unknown) => matchStatementLine(payload),
  autoCategorize: (payload: unknown) => autoCategorize(payload),
  reconcile: (payload: unknown) => reconcile(payload),
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock('@pravah/ui-web/components/toaster', () => ({
  toast: {
    success: (message: string) => toastSuccess(message),
    error: (message: string) => toastError(message),
  },
}));

const BANK = '00000000-0000-4000-8000-0000000000b1';
const CHARGES = '00000000-0000-4000-8000-0000000000c1';

const lines = [
  statementLine({
    id: 'l-sale',
    txnDate: '2026-10-10',
    narration: 'NEFT ASHA',
    credit: inr('1250000'),
  }),
  statementLine({
    id: 'l-fee',
    txnDate: '2026-10-12',
    narration: 'SMS CHARGES',
    debit: inr('5900'),
    categoryAccountId: CHARGES,
  }),
];

const ledger = generalLedger([
  ledgerEntry({
    journalId: 'j-old',
    journalNumber: 'JV/2026-27/0040',
    journalDate: '2026-09-20',
    narration: 'Same amount, too early',
    debit: inr('1250000'),
  }),
  ledgerEntry({
    journalId: 'j-sale',
    journalNumber: 'JV/2026-27/0042',
    journalDate: '2026-10-09',
    narration: 'Payment from Asha',
    debit: inr('1250000'),
  }),
  ledgerEntry({
    journalId: 'j-rent',
    journalNumber: 'JV/2026-27/0043',
    journalDate: '2026-10-11',
    narration: 'Rent',
    credit: inr('2500000'),
  }),
]);

function renderWorkspace(canEdit = true) {
  return renderWithIntl(
    <ReconcileWorkspace
      orgSlug="chai-point"
      bankAccount={{ id: BANK, name: 'HDFC Current', currency: 'INR' }}
      lines={lines}
      ledger={ledger}
      accounts={[
        accountOption({ id: CHARGES, code: '5400', name: 'Bank Charges', type: 'expense' }),
      ]}
      reconciliations={[]}
      today="2026-10-26"
      canEdit={canEdit}
    />,
  );
}

describe('ReconcileWorkspace matching state', { timeout: 20_000 }, () => {
  beforeEach(() => {
    matchStatementLine.mockReset();
    autoCategorize.mockReset();
    reconcile.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it('suggests the same-amount journal closest in date as the best match', async () => {
    const { user } = renderWorkspace();
    expect(
      screen.getByText('Pick a statement line to see the ledger entries that could match it.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /NEFT ASHA/ }));
    const suggested = screen.getByRole('heading', { name: 'Suggested matches' }).parentElement;
    if (!suggested) throw new Error('suggestions section missing');
    const options = within(suggested).getAllByRole('button');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('JV/2026-27/0042');
    expect(options[0]).toHaveTextContent('Best match');
    expect(screen.getByRole('button', { name: 'Match' })).toBeDisabled();
  });

  it('matches the chosen journal, moving the line out of the unmatched list at once', async () => {
    let resolveMatch: (value: unknown) => void = () => undefined;
    matchStatementLine.mockReturnValue(
      new Promise((resolve) => {
        resolveMatch = resolve;
      }),
    );
    const { user } = renderWorkspace();
    expect(screen.getByTestId('unmatched-count')).toHaveTextContent('2');
    await user.click(screen.getByRole('button', { name: /NEFT ASHA/ }));
    await user.click(screen.getByRole('button', { name: /JV\/2026-27\/0042/ }));
    const match = screen.getByRole('button', { name: 'Match to JV/2026-27/0042' });
    expect(match).toBeEnabled();
    await user.click(match);

    expect(matchStatementLine).toHaveBeenCalledWith({
      orgSlug: 'chai-point',
      input: { action: 'match_journal', lineId: 'l-sale', journalId: 'j-sale' },
    });
    await waitFor(() => expect(screen.getByTestId('unmatched-count')).toHaveTextContent('1'));
    expect(screen.queryByRole('button', { name: /NEFT ASHA/ })).not.toBeInTheDocument();
    resolveMatch({ ok: true, data: { line: lines[0], journal: null } });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Line matched'));
  });

  it('shows the difference instead of matching a journal with another amount', async () => {
    const { user } = renderWorkspace();
    await user.click(screen.getByRole('button', { name: /NEFT ASHA/ }));
    await user.click(screen.getByText('2 other open entries'));
    await user.click(screen.getByRole('button', { name: /JV\/2026-27\/0043/ }));
    expect(screen.getByRole('button', { name: 'Match to JV/2026-27/0043' })).toBeDisabled();
    expect(screen.getByText('The amounts differ by ₹37,500.00.')).toBeInTheDocument();
  });

  it("creates an entry for a bank charge from the rule's suggested account", async () => {
    matchStatementLine.mockResolvedValue({ ok: true, data: { line: lines[1], journal: null } });
    const { user } = renderWorkspace();
    await user.click(screen.getByRole('button', { name: /SMS CHARGES/ }));
    expect(screen.getByRole('combobox', { name: 'Account' })).toHaveTextContent(
      '5400 · Bank Charges',
    );
    await user.click(screen.getByRole('button', { name: 'Create entry and match' }));
    expect(matchStatementLine).toHaveBeenCalledWith({
      orgSlug: 'chai-point',
      input: {
        action: 'categorize',
        lineId: 'l-fee',
        categoryAccountId: CHARGES,
        narration: 'SMS CHARGES',
      },
    });
  });

  it('puts the line back when the server refuses the match', async () => {
    // What `defineAction` returns for a domain error: the code and its translated message.
    matchStatementLine.mockResolvedValue({
      ok: false,
      error: {
        code: 'ACCT_STATEMENT_LINE_ALREADY_MATCHED',
        message: 'This line is already matched. Unmatch it first.',
        fieldErrors: {},
      },
    });
    const { user } = renderWorkspace();
    await user.click(screen.getByRole('button', { name: /NEFT ASHA/ }));
    await user.click(screen.getByRole('button', { name: /JV\/2026-27\/0042/ }));
    await user.click(screen.getByRole('button', { name: 'Match to JV/2026-27/0042' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('This line is already matched. Unmatch it first.'),
    );
    await waitFor(() => expect(screen.getByTestId('unmatched-count')).toHaveTextContent('2'));
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('is read-only without the permission or plan', async () => {
    const { user } = renderWorkspace(false);
    await user.click(screen.getByRole('button', { name: /NEFT ASHA/ }));
    expect(screen.queryByRole('button', { name: 'Match' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish reconciliation' })).not.toBeInTheDocument();
  });
});
