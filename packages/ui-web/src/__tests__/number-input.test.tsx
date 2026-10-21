import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NumberInput, type NumberInputProps } from '../components/number-input';
import { parseNumberDraft, sanitizeNumberDraft } from '../lib/number-format';
import { renderWithProviders, screen } from './test-utils';

type DemoProps = Partial<Omit<NumberInputProps, 'value' | 'onValueChange'>> & {
  initial?: number | null;
  onChange?: (value: number | null) => void;
};

function Demo({ initial = null, onChange, ...props }: DemoProps) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <NumberInput
      aria-label="Quantity"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      {...props}
    />
  );
}

describe('NumberInput', () => {
  it('keeps the decimal point while typing and emits the parsed value', async () => {
    const onChange = vi.fn<(value: number | null) => void>();
    const { user } = renderWithProviders(<Demo onChange={onChange} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '1.5');
    expect(input).toHaveValue('1.5');
    expect(onChange.mock.calls.map(([value]) => value)).toEqual([1, 1.5]);
  });

  it('accepts a leading minus when negatives are allowed', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '-3');
    expect(input).toHaveValue('-3');
    expect(onChange).toHaveBeenLastCalledWith(-3);
  });

  it('drops the minus and the decimal point when min is 0 and precision is 0', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} min={0} precision={0} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '-1.5');
    expect(input).toHaveValue('15');
    expect(onChange).toHaveBeenLastCalledWith(15);
  });

  it('clamps and rounds on blur, not while typing', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} max={10} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '15');
    expect(onChange).toHaveBeenLastCalledWith(15);
    await user.tab();
    expect(input).toHaveValue('10');
    expect(onChange).toHaveBeenLastCalledWith(10);
  });

  it('reports null for an empty or incomplete draft', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} initial={4} />);
    const input = screen.getByLabelText('Quantity');
    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith(null);
    await user.type(input, '-');
    expect(input).toHaveValue('-');
    expect(onChange).toHaveBeenCalledTimes(1);
    await user.tab();
    expect(input).toHaveValue('');
  });

  it('steps with the arrow keys and the stepper buttons', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <Demo onChange={onChange} initial={1.5} step={0.5} min={0} max={3} stepper />,
    );
    const input = screen.getByLabelText('Quantity');
    await user.click(input);
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('2');
    await user.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(input).toHaveValue('3');
    expect(onChange).toHaveBeenLastCalledWith(3);
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(input).toHaveValue('2.5');
    expect(onChange).toHaveBeenLastCalledWith(2.5);
  });

  it('follows a value changed from outside', () => {
    const { rerender } = renderWithProviders(
      <NumberInput aria-label="Quantity" value={2} onValueChange={() => undefined} />,
    );
    const input = screen.getByLabelText('Quantity');
    expect(input).toHaveValue('2');
    rerender(<NumberInput aria-label="Quantity" value={7} onValueChange={() => undefined} />);
    expect(input).toHaveValue('7');
  });

  it('sanitises and parses drafts', () => {
    expect(sanitizeNumberDraft('1,234.567', 2, true)).toBe('1234.56');
    expect(sanitizeNumberDraft('--1-2', 2, true)).toBe('-12');
    expect(sanitizeNumberDraft('-1', 2, false)).toBe('1');
    expect(sanitizeNumberDraft('1.2.3', 2, true)).toBe('1.23');
    expect(sanitizeNumberDraft('1.5', 0, true)).toBe('15');
    expect(parseNumberDraft('')).toBeNull();
    expect(parseNumberDraft('-')).toBeNull();
    expect(parseNumberDraft('.')).toBeNull();
    expect(parseNumberDraft('1.')).toBe(1);
    expect(parseNumberDraft('.5')).toBe(0.5);
    expect(parseNumberDraft('-.5')).toBe(-0.5);
  });
});
