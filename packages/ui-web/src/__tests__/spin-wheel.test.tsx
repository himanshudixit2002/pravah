import { describe, expect, it, vi } from 'vitest';
import { SpinWheel, rotationForIndex } from '../motion/spin-wheel';
import { renderWithProviders, screen, waitFor } from './test-utils';

const segments = [
  { id: 'a', label: '₹50' },
  { id: 'b', label: '₹100' },
  { id: 'c', label: 'Free coffee' },
  { id: 'd', label: 'Try again' },
];

describe('SpinWheel', () => {
  it('computes a rotation that lands the chosen segment under the pointer', () => {
    const count = 4;
    for (let index = 0; index < count; index += 1) {
      const deg = rotationForIndex(index, count, 3, 0);
      const landed = ((360 - (deg % 360)) % 360) / (360 / count);
      expect(Math.floor(landed)).toBe(index);
      expect(deg).toBeGreaterThanOrEqual(3 * 360);
    }
  });

  it('settles on the server-decided index and announces it', async () => {
    const onSettled = vi.fn();
    renderWithProviders(
      <SpinWheel segments={segments} targetIndex={2} onSettled={onSettled} duration={0.01} />,
    );
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith(2, segments[2]));
    expect(screen.getByText('Landed on Free coffee')).toBeInTheDocument();
  });

  it('does not spin until a target is given', () => {
    const onSettled = vi.fn();
    renderWithProviders(<SpinWheel segments={segments} targetIndex={null} onSettled={onSettled} />);
    expect(onSettled).not.toHaveBeenCalled();
    expect(screen.getByRole('img', { name: 'Prize wheel' })).toBeInTheDocument();
  });
});
