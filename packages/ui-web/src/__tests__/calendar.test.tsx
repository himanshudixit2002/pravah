import { useState } from 'react';
import { addDays, format } from 'date-fns';
import { describe, expect, it, vi } from 'vitest';
import { Calendar } from '../components/calendar';
import { act, renderWithProviders, screen, within } from './test-utils';

const today = new Date(2026, 9, 10); // Saturday 10 October 2026

function dayButton(date: Date) {
  return screen.getByRole('button', { name: format(date, 'EEEE, d MMMM yyyy') });
}

function Demo({ onChange }: { onChange: (date: Date | null) => void }) {
  const [value, setValue] = useState<Date | null>(null);
  return (
    <Calendar
      mode="single"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      today={today}
    />
  );
}

describe('Calendar', () => {
  it('structures the grid as rows of gridcells', () => {
    renderWithProviders(<Demo onChange={vi.fn()} />);
    const grid = screen.getByRole('grid');
    const rows = within(grid).getAllByRole('row');
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows.slice(1)) {
      expect(within(row).getAllByRole('gridcell')).toHaveLength(7);
    }
    expect(within(rows[0]!).getAllByRole('columnheader')).toHaveLength(7);
    expect(
      within(grid)
        .getAllByRole('button')
        .filter((b) => b.tabIndex === 0),
    ).toHaveLength(1);
    expect(dayButton(today)).toHaveAttribute('aria-current', 'date');
  });

  it('moves DOM focus with the arrow keys, Home/End and PageDown', async () => {
    const { user } = renderWithProviders(<Demo onChange={vi.fn()} />);
    await user.tab();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dayButton(today)).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(dayButton(addDays(today, 1))).toHaveFocus();
    expect(dayButton(today)).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowDown}');
    expect(dayButton(addDays(today, 8))).toHaveFocus();

    await user.keyboard('{Home}');
    expect(dayButton(new Date(2026, 9, 12))).toHaveFocus();
    await user.keyboard('{End}');
    expect(dayButton(new Date(2026, 9, 18))).toHaveFocus();

    await user.keyboard('{PageDown}');
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(dayButton(new Date(2026, 10, 18))).toHaveFocus();
  });

  it('selects the focused day with Enter after crossing a month boundary', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(<Demo onChange={onChange} />);
    act(() => dayButton(new Date(2026, 9, 31)).focus());
    await user.keyboard('{ArrowRight}');
    const first = new Date(2026, 10, 1);
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(dayButton(first)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(first);
    expect(dayButton(first)).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps disabled days focusable but not selectable', async () => {
    const onChange = vi.fn();
    const { user } = renderWithProviders(
      <Calendar mode="single" value={null} onValueChange={onChange} today={today} min={today} />,
    );
    act(() => dayButton(today).focus());
    await user.keyboard('{ArrowLeft}');
    const yesterday = dayButton(addDays(today, -1));
    expect(yesterday).toHaveFocus();
    expect(yesterday).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves focus to today from the Today button', async () => {
    const { user } = renderWithProviders(<Demo onChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('October 2026')).toBeInTheDocument();
    expect(dayButton(today)).toHaveFocus();
  });
});
