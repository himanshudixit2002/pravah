import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Combobox, type ComboboxOption } from '../components/combobox';
import { SimpleSelect } from '../components/select';
import { renderWithProviders, screen, waitFor } from './test-utils';

const options: ComboboxOption[] = [
  { value: 'inr', label: 'Indian Rupee' },
  { value: 'usd', label: 'US Dollar' },
  { value: 'eur', label: 'Euro' },
];

function ComboDemo({ onChange }: { onChange: (value: string | null) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Combobox
      aria-label="Currency"
      options={options}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('Combobox', () => {
  it('opens with the keyboard, filters and selects with Enter', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<ComboDemo onChange={onChange} />);
    const trigger = screen.getByRole('combobox', { name: 'Currency' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('eur');
    await waitFor(() => expect(screen.getByRole('option', { name: /Euro/ })).toBeInTheDocument());
    expect(screen.queryByRole('option', { name: /US Dollar/ })).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('eur');
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
    expect(trigger).toHaveTextContent('Euro');
  });

  it('supports multi select with chips', async () => {
    function Multi() {
      const [value, setValue] = useState<string[]>([]);
      return (
        <Combobox
          multi
          aria-label="Currencies"
          options={options}
          value={value}
          onValueChange={setValue}
        />
      );
    }
    const { user } = renderWithProviders(<Multi />);
    const trigger = screen.getByRole('combobox', { name: 'Currencies' });
    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: /Indian Rupee/ }));
    await user.click(screen.getByRole('option', { name: /Euro/ }));
    expect(trigger).toHaveTextContent('Indian Rupee');
    expect(trigger).toHaveTextContent('Euro');
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('keeps chip removal and clear as real buttons outside the combobox', async () => {
    const onChange = vi.fn();
    function Multi() {
      const [value, setValue] = useState<string[]>(['inr', 'eur']);
      return (
        <Combobox
          multi
          aria-label="Currencies"
          options={options}
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }
    const { user } = renderWithProviders(<Multi />);
    const trigger = screen.getByRole('combobox', { name: 'Currencies' });
    expect(trigger.querySelectorAll('button, [role="button"]')).toHaveLength(0);

    const removeEuro = screen.getByRole('button', { name: 'Remove Euro' });
    expect(trigger.contains(removeEuro)).toBe(false);
    await user.click(removeEuro);
    expect(onChange).toHaveBeenLastCalledWith(['inr']);
    expect(trigger).toHaveFocus();

    await user.keyboard('{Backspace}');
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument();
  });

  it('clears a single selection from the sibling clear button', async () => {
    const onChange = vi.fn();
    function Single() {
      const [value, setValue] = useState<string | null>('usd');
      return (
        <Combobox
          aria-label="Currency"
          options={options}
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }
    const { user } = renderWithProviders(<Single />);
    const trigger = screen.getByRole('combobox', { name: 'Currency' });
    expect(trigger).toHaveTextContent('US Dollar');
    const clear = screen.getByRole('button', { name: 'Clear selection' });
    expect(trigger.contains(clear)).toBe(false);
    await user.click(clear);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(trigger).toHaveTextContent('Select…');
    expect(trigger).toHaveFocus();
  });
});

describe('SimpleSelect', () => {
  it('navigates options with arrow keys and selects', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <SimpleSelect
        aria-label="Plan"
        placeholder="Choose"
        onValueChange={onChange}
        options={[
          { value: 'free', label: 'Free' },
          { value: 'pro', label: 'Pro' },
        ]}
      />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Plan' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const pro = await screen.findByRole('option', { name: 'Pro' });
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(pro).toHaveAttribute('data-highlighted'));
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('pro');
  });
});
