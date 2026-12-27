import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPublic } from '../test-utils';
import { InvoiceClaimForm } from './invoice-claim-form';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const submitInvoiceClaim = vi.fn();
const submitUploadClaim = vi.fn();
vi.mock('../server/actions', () => ({
  submitInvoiceClaim: (input: unknown) => submitInvoiceClaim(input),
  submitUploadClaim: (input: unknown) => submitUploadClaim(input),
}));

/** The real uploader talks to storage; here it hands back one ready file when clicked. */
vi.mock('@/components/file-upload/file-upload', () => ({
  FileUpload: ({ onUploaded }: { onUploaded: (file: { id: string }) => void }) => (
    <button type="button" onClick={() => onUploaded({ id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d' })}>
      upload stub
    </button>
  ),
}));

const TODAY = '2026-10-26';
const chaiPoint = { slug: 'chai-point', name: 'Chai Point' };
const noSuggestions = () => Promise.resolve({ status: 'ready' as const, value: [] });

function renderForm(overrides: Partial<Parameters<typeof InvoiceClaimForm>[0]> = {}) {
  return renderPublic(
    <InvoiceClaimForm
      mode="invoice"
      today={TODAY}
      signedIn
      initialBusiness={chaiPoint}
      returnPath="/claim?method=invoice&business=chai-point"
      captcha={{ siteKey: null }}
      fetcher={noSuggestions}
      {...overrides}
    />,
  );
}

describe('InvoiceClaimForm (claim form validation)', () => {
  beforeEach(() => {
    push.mockReset();
    submitInvoiceClaim.mockReset();
    submitUploadClaim.mockReset();
  });

  it('explains every missing field and sends nothing', async () => {
    const user = userEvent.setup();
    renderForm({ initialBusiness: null });
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(screen.getByText('Choose the business you bought from.')).toBeInTheDocument();
    expect(screen.getByText('Enter the invoice number.')).toBeInTheDocument();
    expect(screen.getByText('Enter the invoice amount.')).toBeInTheDocument();
    expect(screen.getByText('Enter the invoice date.')).toBeInTheDocument();
    expect(screen.getByLabelText('Invoice number')).toHaveAttribute('aria-invalid', 'true');
    expect(submitInvoiceClaim).not.toHaveBeenCalled();
  });

  it('refuses invoice numbers with spaces and dates in the future', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText('Invoice number'), 'INV 42');
    await user.type(screen.getByLabelText('Invoice amount'), '1250');
    await user.type(screen.getByLabelText('Invoice date'), '2026-10-27');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(screen.getByText('Use only letters, digits and / - _ . in the invoice number.')).toBeInTheDocument();
    expect(screen.getByText('The invoice date cannot be in the future.')).toBeInTheDocument();
    expect(submitInvoiceClaim).not.toHaveBeenCalled();
  });

  it('submits a valid claim in minor units and shows the confirmation', async () => {
    const user = userEvent.setup();
    submitInvoiceClaim.mockResolvedValue({ ok: true, data: { claimId: 'c1', status: 'submitted' } });
    renderForm();
    await user.type(screen.getByLabelText('Invoice number'), 'INV/2026/0042');
    await user.type(screen.getByLabelText('Invoice amount'), '1250');
    await user.type(screen.getByLabelText('Invoice date'), '2026-10-20');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(submitInvoiceClaim).toHaveBeenCalledWith({
      businessSlug: 'chai-point',
      invoiceNumber: 'INV/2026/0042',
      amountMinor: '125000',
      invoiceDate: '2026-10-20',
    });
    expect(await screen.findByText('Claim submitted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View my claims' })).toHaveAttribute('href', '/account/claims');
  });

  it('keeps what was typed and says claims open soon while rewards is not connected', async () => {
    const user = userEvent.setup();
    submitInvoiceClaim.mockResolvedValue({
      ok: false,
      error: { code: 'PUBLIC_NOT_CONNECTED', message: 'Something went wrong', fieldErrors: {} },
    });
    renderForm();
    await user.type(screen.getByLabelText('Invoice number'), 'INV-7');
    await user.type(screen.getByLabelText('Invoice amount'), '99');
    await user.type(screen.getByLabelText('Invoice date'), '2026-10-25');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(await screen.findByText(/Claims open soon/)).toBeInTheDocument();
    expect(screen.getByLabelText('Invoice number')).toHaveValue('INV-7');
  });

  it('sends a session that expired meanwhile to sign-in and back', async () => {
    const user = userEvent.setup();
    submitInvoiceClaim.mockResolvedValue({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in', fieldErrors: {} } });
    renderForm();
    await user.type(screen.getByLabelText('Invoice number'), 'INV-7');
    await user.type(screen.getByLabelText('Invoice amount'), '99');
    await user.type(screen.getByLabelText('Invoice date'), '2026-10-25');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(push).toHaveBeenCalledWith('/sign-in?next=%2Fclaim%3Fmethod%3Dinvoice%26business%3Dchai-point');
  });

  it('asks signed-out visitors to sign in first, returning to the same form', () => {
    renderForm({ signedIn: false });
    expect(screen.queryByRole('button', { name: 'Submit claim' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in to submit' })).toHaveAttribute(
      'href',
      '/sign-in?next=%2Fclaim%3Fmethod%3Dinvoice%26business%3Dchai-point',
    );
  });

  it('needs the invoice file and the CAPTCHA for an external invoice', async () => {
    const user = userEvent.setup();
    submitUploadClaim.mockResolvedValue({ ok: true, data: { claimId: 'c2', status: 'under_review' } });
    renderForm({ mode: 'upload' });
    await user.type(screen.getByLabelText('Invoice number'), 'BILL-9');
    await user.type(screen.getByLabelText('Invoice amount'), '450');
    await user.type(screen.getByLabelText('Invoice date'), '2026-10-24');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(screen.getByText('Add a photo or PDF of the invoice.')).toBeInTheDocument();
    expect(screen.getByText('Complete the verification.')).toBeInTheDocument();
    expect(submitUploadClaim).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'upload stub' }));
    await user.click(screen.getByRole('checkbox', { name: /I am not a robot/ }));
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));
    expect(submitUploadClaim).toHaveBeenCalledWith({
      businessSlug: 'chai-point',
      invoiceNumber: 'BILL-9',
      amountMinor: '45000',
      invoiceDate: '2026-10-24',
      fileIds: ['9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'],
      captchaToken: 'mock-turnstile-token',
    });
  });
});
