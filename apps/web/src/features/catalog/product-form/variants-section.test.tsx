import { Form, useZodForm } from '@pravah/ui-web/components/form';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../shared/test-utils';
import { ProductFormSchema, blankVariantRow, emptyProductForm, type ProductFormValues } from './form-model';
import { VariantsSection } from './sections/variants-section';

function Harness({
  defaultValues,
  onSubmit,
  children,
}: {
  readonly defaultValues: ProductFormValues;
  readonly onSubmit: (values: ProductFormValues) => void;
  readonly children: ReactNode;
}) {
  const form = useZodForm({ schema: ProductFormSchema, defaultValues });
  return (
    <Form form={form} onSubmit={onSubmit}>
      {children}
      <button type="submit">Submit</button>
    </Form>
  );
}

/** Typing through many inputs is slow on a busy machine; the assertions are what matter. */
const INTERACTION_TIMEOUT_MS = 20_000;

const named = (): ProductFormValues => ({ ...emptyProductForm({ unit: 'pcs' }), name: 'Cotton tee' });

describe('VariantsSection', () => {
  it('generates one row per combination of the option values', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <Harness defaultValues={named()} onSubmit={vi.fn()}>
        <VariantsSection currency="INR" />
      </Harness>,
    );

    // the switch's label also holds its hint, so match the start of the name
    await user.click(screen.getByRole('switch', { name: /^This product has options/ }));
    await user.type(screen.getByLabelText('Option'), 'Size');
    await user.type(screen.getByLabelText('Values'), 'S{Enter}M{Enter}');
    expect(await screen.findByText('2 variants')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add option' }));
    await user.type(screen.getAllByLabelText('Option')[1] ?? document.body, 'Colour');
    await user.type(screen.getAllByLabelText('Values')[1] ?? document.body, 'Red{Enter}Blue{Enter}');

    expect(await screen.findByText('4 variants')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('S / Red'),
      expect.stringContaining('S / Blue'),
      expect.stringContaining('M / Red'),
      expect.stringContaining('M / Blue'),
    ]);
    // the variant the product started with keeps being the default (first combination)
    expect(screen.getByRole('radio', { name: 'Make S / Red the default variant' })).toBeChecked();
  }, INTERACTION_TIMEOUT_MS);

  it('copies the default prices to every variant', async () => {
    const user = userEvent.setup({ delay: null });
    const onSubmit = vi.fn();
    const values: ProductFormValues = {
      ...named(),
      hasVariants: true,
      optionAxes: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        { ...blankVariantRow({ Size: 'S' }), isDefault: true, selling: '49900', mrp: '59900' },
        { ...blankVariantRow({ Size: 'M' }) },
      ],
    };
    renderWithProviders(
      <Harness defaultValues={values} onSubmit={onSubmit}>
        <VariantsSection currency="INR" />
      </Harness>,
    );

    await user.click(screen.getByRole('button', { name: 'Copy default prices to all' }));
    await user.click(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const submitted = onSubmit.mock.calls[0]?.[0] as ProductFormValues;
    expect(submitted.variants.map((variant) => [variant.selling, variant.mrp])).toEqual([
      ['49900', '59900'],
      ['49900', '59900'],
    ]);
  });
});

describe('pricing validation', () => {
  it('refuses a selling price above the MRP and accepts it once fixed', async () => {
    const user = userEvent.setup({ delay: null });
    const onSubmit = vi.fn();
    renderWithProviders(
      <Harness defaultValues={named()} onSubmit={onSubmit}>
        <VariantsSection currency="INR" />
      </Harness>,
    );

    await user.type(screen.getByLabelText('MRP'), '100');
    await user.type(screen.getByLabelText(/Selling price/), '150');
    await user.click(screen.getByRole('button', { name: 'Submit' }));

    expect(await screen.findByText('The selling price cannot be more than the MRP.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    const selling = screen.getByLabelText(/Selling price/);
    await user.clear(selling);
    await user.type(selling, '90');
    await user.click(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const submitted = onSubmit.mock.calls[0]?.[0] as ProductFormValues;
    expect(submitted.variants[0]).toMatchObject({ mrp: '10000', selling: '9000' });
    expect(screen.getByText('10% off MRP')).toBeInTheDocument();
  }, INTERACTION_TIMEOUT_MS);

  it('requires a selling price', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <Harness defaultValues={named()} onSubmit={vi.fn()}>
        <VariantsSection currency="INR" />
      </Harness>,
    );
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
  });
});
