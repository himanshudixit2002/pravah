import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  CommandPalette,
  useCommandPaletteHotkey,
  type CommandGroup,
} from '../components/command-palette';
import { renderWithProviders, screen, waitFor } from './test-utils';

function Demo({ onSelect }: { onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  useCommandPaletteHotkey(() => setOpen(true));
  const groups: CommandGroup[] = [
    {
      id: 'actions',
      heading: 'Actions',
      items: [
        {
          id: 'new-invoice',
          label: 'Create invoice',
          shortcut: 'mod+i',
          onSelect: () => onSelect('new-invoice'),
        },
        { id: 'new-customer', label: 'Add customer', onSelect: () => onSelect('new-customer') },
      ],
    },
    {
      id: 'nav',
      heading: 'Go to',
      items: [
        {
          id: 'reports',
          label: 'Reports',
          keywords: ['analytics'],
          onSelect: () => onSelect('reports'),
        },
      ],
    },
  ];
  return <CommandPalette open={open} onOpenChange={setOpen} groups={groups} />;
}

describe('CommandPalette', () => {
  it('opens with mod+k, filters by text and keywords, runs the selected item', async () => {
    const onSelect = vi.fn();
    const { user } = renderWithProviders(<Demo onSelect={onSelect} />);
    await user.keyboard('{Meta>}k{/Meta}');
    const input = await screen.findByPlaceholderText('Type a command or search…');
    expect(input).toHaveFocus();
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await user.keyboard('analytics');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: /Reports/ })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('reports');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the empty message when nothing matches', async () => {
    const { user } = renderWithProviders(<Demo onSelect={vi.fn()} />);
    await user.keyboard('{Control>}k{/Control}');
    await screen.findByRole('dialog');
    await user.keyboard('zzzz');
    expect(await screen.findByText('No results found')).toBeInTheDocument();
  });
});
