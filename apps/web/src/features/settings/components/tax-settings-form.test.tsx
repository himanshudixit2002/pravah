import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { TaxSettingsForm, type TaxSettingsFormProps } from './tax-settings-form';

const STATES = [
  { value: '27', label: '27 · Maharashtra' },
  { value: '29', label: '29 · Karnataka' },
];

const EMPTY_TAX = {
  gstin: null,
  pan: null,
  stateCode: null,
  compositionScheme: false,
  roundingMode: 'invoice' as const,
};

function setup(overrides: Partial<TaxSettingsFormProps> = {}) {
  const onSave = vi.fn<TaxSettingsFormProps['onSave']>(async (tax) => ({
    ok: true as const,
    data: { tax },
  }));
  renderWithIntl(
    <TaxSettingsForm value={EMPTY_TAX} stateOptions={STATES} onSave={onSave} {...overrides} />,
  );
  return { onSave, user: userEvent.setup() };
}

describe('TaxSettingsForm', () => {
  it('rejects a GSTIN that is not in the 15-character format', async () => {
    const { onSave, user } = setup();
    await user.type(screen.getByLabelText('GSTIN'), '27ABCDE1234F1Z');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a valid 15-character GSTIN.')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('rejects a GSTIN registered in another state than the one selected', async () => {
    const { onSave, user } = setup({ value: { ...EMPTY_TAX, stateCode: '29' } });
    await user.type(screen.getByLabelText('GSTIN'), '27aapfu0939f1zv');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The GSTIN starts with a different state code.'),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves a valid GSTIN in upper case with its state', async () => {
    const { onSave, user } = setup({ value: { ...EMPTY_TAX, stateCode: '27' } });
    await user.type(screen.getByLabelText('GSTIN'), '27aapfu0939f1zv');
    await user.type(screen.getByLabelText('PAN'), 'aapfu0939f');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        gstin: '27AAPFU0939F1ZV',
        pan: 'AAPFU0939F',
        stateCode: '27',
        compositionScheme: false,
        roundingMode: 'invoice',
      }),
    );
  });

  it('flags a PAN that differs from the one inside the GSTIN', async () => {
    const { onSave, user } = setup({ value: { ...EMPTY_TAX, stateCode: '27' } });
    await user.type(screen.getByLabelText('GSTIN'), '27AAPFU0939F1ZV');
    await user.type(screen.getByLabelText('PAN'), 'BBPFU0939F');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('The PAN does not match the one inside the GSTIN.'),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the server message on the field it belongs to', async () => {
    const onSave = vi.fn<TaxSettingsFormProps['onSave']>(async () => ({
      ok: false as const,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Please check the highlighted fields.',
        fieldErrors: { 'tax.gstin': ['This value is not valid.'] },
      },
    }));
    const { user } = setup({ value: { ...EMPTY_TAX, stateCode: '27' }, onSave });
    await user.type(screen.getByLabelText('GSTIN'), '27AAPFU0939F1ZV');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This value is not valid.')).toBeInTheDocument();
  });
});
