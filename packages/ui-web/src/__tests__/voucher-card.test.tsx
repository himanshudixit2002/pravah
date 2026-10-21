import { describe, expect, it } from 'vitest';
import { VoucherCard } from '../motion/voucher-card';
import { renderWithProviders, screen } from './test-utils';

describe('VoucherCard', () => {
  it('flips with click and keyboard and keeps the hidden face out of the accessibility tree', async () => {
    const { user } = renderWithProviders(
      <VoucherCard
        title="₹200 off"
        issuer="Chai Point"
        code="CHAI200"
        status="active"
        tier="gold"
        back="Valid on orders above ₹999"
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Show voucher details' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const front = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    const back = front?.nextElementSibling;
    expect(front).toHaveAttribute('aria-hidden', 'false');
    expect(back).toHaveAttribute('aria-hidden', 'true');
    expect(back).toHaveAttribute('inert');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveTextContent('Show voucher front');
    expect(back).toHaveAttribute('aria-hidden', 'false');
    expect(front).toHaveAttribute('inert');
    expect(screen.getByText('CHAI200')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the status ribbon', () => {
    renderWithProviders(
      <VoucherCard
        title="Free coffee"
        issuer="Chai Point"
        status="expired"
        labels={{
          status: {
            active: 'Active',
            claimed: 'Claimed',
            redeemed: 'Redeemed',
            expired: 'Gone',
            locked: 'Locked',
          },
        }}
      />,
    );
    expect(screen.getByText('Gone')).toBeInTheDocument();
  });
});
