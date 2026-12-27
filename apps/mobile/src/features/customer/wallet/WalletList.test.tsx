import { Text } from '@pravah/ui-native';
import { screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { renderWithProviders } from '@/test-utils/render';
import { type WalletItem } from '../data/rewards';
import { DAY, iso, NOW, ORG_B, walletItem } from '../testing/fixtures';
import { DEFAULT_WALLET_FILTER, type WalletFilter } from './wallet-filter';
import { WalletList } from './WalletList';

const items: WalletItem[] = [
  walletItem({ id: 'active-a', title: '₹100 off', expiresAt: iso(10 * DAY) }),
  walletItem({ id: 'soon-a', title: 'Free chai', expiresAt: iso(DAY) }),
  walletItem({
    id: 'active-b',
    title: '20% off biryani',
    kind: 'coupon',
    organizationId: ORG_B,
    businessName: 'Biryani House',
    businessSlug: 'biryani-house',
    expiresAt: iso(5 * DAY),
  }),
  walletItem({ id: 'used-a', title: 'Samosa on us', state: 'redeemed', redeemedAt: iso(-DAY) }),
  walletItem({ id: 'expired-a', title: 'Old offer', state: 'expired', expiresAt: iso(-DAY) }),
];

function Harness({ onOpen = jest.fn() }: { readonly onOpen?: (item: WalletItem) => void }) {
  const [filter, setFilter] = useState<WalletFilter>(DEFAULT_WALLET_FILTER);
  return (
    <WalletList
      items={items}
      nowMs={NOW}
      filter={filter}
      onFilterChange={setFilter}
      onOpenItem={onOpen}
      renderActive={(item) => <Text testID={`active-${item.id}`}>{item.title}</Text>}
    />
  );
}

const shown = () => screen.queryAllByTestId(/^active-/).map((node) => node.props.testID as string);

describe('WalletList', () => {
  it('starts on active items, soonest expiry first, with counts on the tabs', async () => {
    await renderWithProviders(<Harness />);

    expect(screen.getByRole('tab', { name: /Active/ })).toBeSelected();
    expect(shown()).toEqual(['active-soon-a', 'active-active-b', 'active-active-a']);
    expect(screen.getByText('Expiring soon')).toBeOnTheScreen();
  });

  it('switches to used and expired tabs', async () => {
    await renderWithProviders(<Harness />);
    const user = userEvent.setup();

    await user.press(screen.getByRole('tab', { name: /Used/ }));
    expect(shown()).toEqual([]);
    expect(screen.getByRole('button', { name: /Chai Point, Samosa on us/ })).toBeOnTheScreen();

    await user.press(screen.getByRole('tab', { name: /Expired/ }));
    expect(screen.getByRole('button', { name: /Old offer/ })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Samosa on us/ })).not.toBeOnTheScreen();
  });

  it('filters by business and by type', async () => {
    await renderWithProviders(<Harness />);
    const user = userEvent.setup();

    await user.press(screen.getByRole('button', { name: 'Biryani House' }));
    expect(shown()).toEqual(['active-active-b']);

    await user.press(screen.getByRole('button', { name: 'All businesses' }));
    await user.press(screen.getByRole('button', { name: 'Vouchers' }));
    expect(shown()).toEqual(['active-soon-a', 'active-active-a']);
  });

  it('says so when a tab is empty for the chosen business', async () => {
    await renderWithProviders(<Harness />);
    const user = userEvent.setup();

    await user.press(screen.getByRole('button', { name: 'Biryani House' }));
    await user.press(screen.getByRole('tab', { name: /Used/ }));

    expect(screen.getByText('Vouchers you redeem will show here.')).toBeOnTheScreen();
  });

  it('opens a used voucher from its details link', async () => {
    const onOpen = jest.fn();
    await renderWithProviders(<Harness onOpen={onOpen} />);
    const user = userEvent.setup();

    await user.press(screen.getByRole('tab', { name: /Used/ }));
    await user.press(screen.getByRole('button', { name: 'Details' }));

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'used-a' }));
  });
});
