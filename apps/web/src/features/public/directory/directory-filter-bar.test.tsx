import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPublic } from '../test-utils';
import { DirectoryFilterBar } from './directory-filter-bar';

const replace = vi.fn();
let search = new URLSearchParams();
let pathname = '/businesses';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname,
  useSearchParams: () => search,
}));

/** The desktop filter panel (the phone sheet holds the same controls when opened). */
function panel() {
  const switches = screen.getAllByRole('switch', { name: 'Open now' });
  const container = switches[switches.length - 1]?.closest('.rounded-xl');
  if (!(container instanceof HTMLElement)) throw new Error('filter panel not found');
  return within(container);
}

describe('DirectoryFilterBar (filters as URL state)', () => {
  beforeEach(() => {
    replace.mockReset();
    search = new URLSearchParams('category=cafe');
    pathname = '/businesses';
  });

  it('writes a toggled filter to the URL, keeping the others', async () => {
    const user = userEvent.setup();
    renderPublic(<DirectoryFilterBar mode="directory" showViewToggle />);
    await user.click(panel().getByRole('switch', { name: 'Open now' }));
    expect(replace).toHaveBeenCalledWith('/businesses?category=cafe&open=1', { scroll: false });
  });

  it('reflects the URL in the controls', () => {
    search = new URLSearchParams('offers=1&verified=1');
    renderPublic(<DirectoryFilterBar mode="directory" />);
    expect(panel().getByRole('switch', { name: 'Has offers' })).toBeChecked();
    expect(panel().getByRole('switch', { name: 'Verified only' })).toBeChecked();
    expect(panel().getByRole('switch', { name: 'Open now' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toBeInTheDocument();
  });

  it('switches between list and map without touching the filters', async () => {
    const user = userEvent.setup();
    renderPublic(<DirectoryFilterBar mode="directory" showViewToggle />);
    await user.click(screen.getByRole('radio', { name: 'Map' }));
    expect(replace).toHaveBeenCalledWith('/businesses?category=cafe&view=map', { scroll: false });
  });

  it('applies a typed city on Enter', async () => {
    const user = userEvent.setup();
    renderPublic(<DirectoryFilterBar mode="directory" />);
    await user.type(panel().getByRole('textbox', { name: 'City' }), 'Jaipur{Enter}');
    expect(replace).toHaveBeenLastCalledWith('/businesses?category=cafe&city=Jaipur', { scroll: false });
  });

  it('clears every filter at once', async () => {
    const user = userEvent.setup();
    search = new URLSearchParams('category=cafe&open=1&rating=4&sort=rating');
    renderPublic(<DirectoryFilterBar mode="directory" />);
    await user.click(panel().getByRole('button', { name: 'Clear filters' }));
    expect(replace).toHaveBeenCalledWith('/businesses?sort=rating', { scroll: false });
  });

  it('keeps the query and result type on the search page', async () => {
    const user = userEvent.setup();
    pathname = '/search';
    search = new URLSearchParams('q=chai&kind=business');
    renderPublic(<DirectoryFilterBar mode="search" />);
    await user.click(panel().getByRole('switch', { name: 'Verified only' }));
    expect(replace).toHaveBeenCalledWith('/search?q=chai&kind=business&verified=1', { scroll: false });
  });
});
