import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AccountOption } from '../model/account-options';
import { renderWithIntl } from '../shared/test-utils';
import { JournalForm } from './journal-form';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const postManualJournal = vi.fn();
vi.mock('../server/actions/journals', () => ({
  postManualJournal: (payload: unknown) => postManualJournal(payload),
}));

vi.mock('@/components/file-upload/file-upload', () => ({ FileUpload: () => null }));

const toastSuccess = vi.fn();
vi.mock('@pravah/ui-web/components/toaster', () => ({
  toast: { success: (message: string) => toastSuccess(message), error: vi.fn() },
}));

const RENT = '00000000-0000-4000-8000-000000000001';
const BANK = '00000000-0000-4000-8000-000000000002';
const CASH = '00000000-0000-4000-8000-000000000003';

function option(
  id: string,
  code: string,
  name: string,
  type: AccountOption['type'],
): AccountOption {
  return {
    id,
    code,
    name,
    type,
    groupKey: 'operating_expenses',
    isBank: false,
    isCash: false,
    isActive: true,
    isSystem: false,
    systemKey: null,
    parentId: null,
    version: 1,
  };
}

const accounts: AccountOption[] = [
  option(RENT, '5100', 'Rent', 'expense'),
  option(BANK, '1100', 'Bank Account', 'asset'),
  option(CASH, '1000', 'Cash in Hand', 'asset'),
];

function renderForm(requiresApproval = false) {
  return renderWithIntl(
    <JournalForm
      orgSlug="chai-point"
      accounts={accounts}
      branches={[]}
      defaultDate="2026-10-26"
      currency="INR"
      requiresApproval={requiresApproval}
    />,
  );
}

type User = ReturnType<typeof renderForm>['user'];

async function chooseAccount(user: User, lineIndex: number, name: RegExp) {
  const line = screen.getByRole('listitem', { name: `Line ${lineIndex + 1}` });
  await user.click(within(line).getByRole('combobox', { name: 'Account' }));
  await user.click(await screen.findByRole('option', { name }));
}

async function typeAmount(user: User, lineIndex: number, side: 'Debit' | 'Credit', value: string) {
  const input = screen.getByRole('textbox', { name: `${side} · Line ${lineIndex + 1}` });
  await user.clear(input);
  await user.type(input, value);
}

describe('JournalForm balance validation', { timeout: 20_000 }, () => {
  beforeEach(() => {
    push.mockReset();
    postManualJournal.mockReset();
    toastSuccess.mockReset();
  });

  it('shows the running totals and how far the journal is out of balance', async () => {
    const { user } = renderForm();
    await typeAmount(user, 0, 'Debit', '1500');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Out of balance by ₹1,500.00');
    await typeAmount(user, 1, 'Credit', '1000');
    expect(status).toHaveTextContent('Out of balance by ₹500.00');
    await typeAmount(user, 1, 'Credit', '1500');
    expect(status).toHaveTextContent('Balanced');
  });

  it('refuses to post an unbalanced journal and says why', async () => {
    const { user } = renderForm();
    await user.type(screen.getByRole('textbox', { name: 'Narration' }), 'October rent');
    await chooseAccount(user, 0, /Rent/);
    await chooseAccount(user, 1, /Bank Account/);
    await typeAmount(user, 0, 'Debit', '25000');
    await typeAmount(user, 1, 'Credit', '20000');
    await user.click(screen.getByRole('button', { name: 'Post journal' }));
    expect(await screen.findByText('Total debits must equal total credits')).toBeInTheDocument();
    expect(postManualJournal).not.toHaveBeenCalled();
  });

  it('flags a line that carries both a debit and a credit', async () => {
    const { user } = renderForm();
    await user.type(screen.getByRole('textbox', { name: 'Narration' }), 'Mixed line');
    await chooseAccount(user, 0, /Rent/);
    await chooseAccount(user, 1, /Bank Account/);
    await typeAmount(user, 0, 'Debit', '100');
    await typeAmount(user, 0, 'Credit', '100');
    await typeAmount(user, 1, 'Credit', '0');
    await user.click(screen.getByRole('button', { name: 'Post journal' }));
    expect(
      await screen.findByText('Enter either a debit or a credit, not both'),
    ).toBeInTheDocument();
    expect(postManualJournal).not.toHaveBeenCalled();
  });

  it('balances the last line with one click', async () => {
    const { user } = renderForm();
    await typeAmount(user, 0, 'Debit', '750.50');
    await user.click(screen.getByRole('button', { name: 'Balance the last line' }));
    expect(screen.getByRole('textbox', { name: 'Credit · Line 2' })).toHaveValue('750.50');
    expect(screen.getByRole('status')).toHaveTextContent('Balanced');
  });

  it('posts a balanced journal as minor units and opens it', async () => {
    postManualJournal.mockResolvedValue({
      ok: true,
      data: {
        id: '00000000-0000-4000-8000-0000000000aa',
        number: 'JV/2026-27/0007',
        status: 'posted',
      },
    });
    const { user } = renderForm();
    await user.type(screen.getByRole('textbox', { name: 'Narration' }), 'October rent');
    await chooseAccount(user, 0, /Rent/);
    await chooseAccount(user, 1, /Bank Account/);
    await typeAmount(user, 0, 'Debit', '25,000.50');
    await typeAmount(user, 1, 'Credit', '25000.50');
    await user.click(screen.getByRole('button', { name: 'Post journal' }));

    await waitFor(() => expect(postManualJournal).toHaveBeenCalledTimes(1));
    const payload = postManualJournal.mock.calls[0]?.[0] as {
      orgSlug: string;
      input: Record<string, unknown>;
    };
    expect(payload.orgSlug).toBe('chai-point');
    expect(payload.input).toMatchObject({
      journalDate: '2026-10-26',
      narration: 'October rent',
      branchId: null,
      saveAsDraft: false,
      lines: [
        { accountId: RENT, debit: { amount: '2500050', currency: 'INR' }, credit: null },
        { accountId: BANK, debit: null, credit: { amount: '2500050', currency: 'INR' } },
      ],
    });
    expect(payload.input.idempotencyKey).toMatch(/^manual:/);
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        '/app/chai-point/accounting/journals/00000000-0000-4000-8000-0000000000aa',
      ),
    );
    expect(toastSuccess).toHaveBeenCalledWith('Journal JV/2026-27/0007 posted');
  });

  it('labels the primary action for approval when the business requires a checker', () => {
    renderForm(true);
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeInTheDocument();
    expect(screen.getByText(/requires a second person/)).toBeInTheDocument();
  });
});
