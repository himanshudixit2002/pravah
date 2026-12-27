import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '../shared/test-utils';
import { DiffViewer, diffRows, displayValue } from './diff-viewer';

describe('diffRows', () => {
  it('uses the stored shallow diff, sorted by field', () => {
    expect(
      diffRows({
        before: null,
        after: null,
        diff: { roleKey: { before: 'cashier', after: 'manager' }, branchIds: { before: null, after: ['a'] } },
      }),
    ).toEqual([
      { field: 'branchIds', before: null, after: ['a'] },
      { field: 'roleKey', before: 'cashier', after: 'manager' },
    ]);
  });

  it('compares before and after field by field when no diff was stored', () => {
    expect(diffRows({ diff: null, before: null, after: { name: 'Main', code: 'MAIN' } })).toEqual([
      { field: 'code', before: null, after: 'MAIN' },
      { field: 'name', before: null, after: 'Main' },
    ]);
  });
});

describe('displayValue', () => {
  it('shows strings bare and structures as JSON', () => {
    expect(displayValue('***********10')).toBe('***********10');
    expect(displayValue({ a: 1 })).toBe('{"a":1}');
    expect(displayValue(null)).toBe('—');
    expect(displayValue(false)).toBe('false');
  });
});

describe('DiffViewer', () => {
  it('renders before and after for every changed field', () => {
    renderWithIntl(
      <DiffViewer
        entry={{ before: null, after: null, diff: { roleKey: { before: 'cashier', after: 'manager' } } }}
      />,
    );
    const row = screen.getByRole('row', { name: /roleKey/ });
    expect(within(row).getByText('cashier')).toBeInTheDocument();
    expect(within(row).getByText('manager')).toBeInTheDocument();
  });

  it('says so when nothing changed', () => {
    renderWithIntl(<DiffViewer entry={{ before: null, after: null, diff: {} }} />);
    expect(screen.getByText('No field changed.')).toBeInTheDocument();
  });
});
