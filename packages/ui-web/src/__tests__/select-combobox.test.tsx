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
