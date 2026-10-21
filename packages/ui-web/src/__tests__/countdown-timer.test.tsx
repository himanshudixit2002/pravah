import { FixedClock } from '@pravah/kernel';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountdownTimer, getCountdownParts } from '../components/countdown-timer';

describe('getCountdownParts', () => {
  it('splits the remaining time into units', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    const target = now + ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000;
    expect(getCountdownParts(target, now)).toEqual({
      days: 2,
      hours: 3,
      minutes: 4,
      seconds: 5,
      totalMs: target - now,
      expired: false,
    });
  });

  it('clamps at zero once the target passes', () => {
    const parts = getCountdownParts('2026-01-01T00:00:00.000Z', Date.UTC(2026, 0, 2));
    expect(parts.expired).toBe(true);
    expect(parts.totalMs).toBe(0);
    expect(parts.seconds).toBe(0);
  });
});

describe('CountdownTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ticks with the injected clock and calls onExpire', () => {
    const clock = new FixedClock('2026-01-01T00:00:00.000Z');
    const onExpire = vi.fn();
    render(
      <CountdownTimer
        target="2026-01-01T00:00:02.000Z"
        clock={clock}
        variant="clock"
        onExpire={onExpire}
      />,
    );
    expect(screen.getByRole('timer')).toHaveTextContent('00:00:02');
    act(() => {
      clock.advance(1000);
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('00:00:01');
    act(() => {
      clock.advance(1000);
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('Expired');
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});
