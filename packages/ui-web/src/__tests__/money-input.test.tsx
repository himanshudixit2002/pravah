import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MoneyInput } from '../components/money-input';
import {
  formatMoneyDraft,
  minorUnitsToMoneyDraft,
  moneyDraftToMinorUnits,
  sanitizeMoneyDraft,
} from '../lib/number-format';
import { renderWithProviders, screen } from './test-utils';

function Demo({
  onChange,
  initial = null,
}: {
  onChange: (v: string | null) => void;
  initial?: string | null;
}) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <MoneyInput
      aria-label="Amount"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('MoneyInput', () => {
  it('groups Indian style as you type and reports minor units', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '123456');
    expect(input).toHaveValue('1,23,456');
    expect(onChange).toHaveBeenLastCalledWith('12345600');
    await user.type(input, '.5');
    expect(input).toHaveValue('1,23,456.5');
    expect(onChange).toHaveBeenLastCalledWith('12345650');
    await user.tab();
    expect(input).toHaveValue('1,23,456.50');
  });

  it('clears to null and ignores letters', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} initial="9900" />);
    const input = screen.getByLabelText('Amount');
    expect(input).toHaveValue('99');
    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith(null);
    await user.type(input, 'ab12c');
    expect(input).toHaveValue('12');
    expect(onChange).toHaveBeenLastCalledWith('1200');
  });

  it('round-trips drafts and minor units', () => {
    expect(minorUnitsToMoneyDraft('12345650', 2)).toEqual({ integer: '123456', fraction: '50' });
    expect(minorUnitsToMoneyDraft('100', 2)).toEqual({ integer: '1', fraction: null });
    expect(moneyDraftToMinorUnits({ integer: '', fraction: null }, 2)).toBeNull();
    expect(moneyDraftToMinorUnits({ integer: '7', fraction: '5' }, 2)).toBe('750');
    expect(formatMoneyDraft(sanitizeMoneyDraft('12,34,567.891', 2), 'indian')).toBe('12,34,567.89');
    expect(formatMoneyDraft(sanitizeMoneyDraft('1234567', 2), 'western')).toBe('1,234,567');
  });
});
