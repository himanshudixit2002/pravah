'use client';

import { type Clock } from '@pravah/kernel';
import { useEffect, useState } from 'react';

/**
 * The current time (epoch ms) from the kernel `Clock`, refreshed every `intervalMs`. Null until
 * mounted, so server and client markup agree; tests drive it with a `FixedClock`.
 */
export function useNow(clock: Clock, intervalMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(clock.now().getTime());
    tick();
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  }, [clock, intervalMs]);
  return now;
}
