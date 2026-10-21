'use client';

import { systemClock, type Clock } from '@pravah/kernel';
import { useState, useSyncExternalStore } from 'react';

interface TickStore {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => number;
  getServerSnapshot: () => number | null;
}

function createTickStore(clock: Clock, intervalMs: number): TickStore {
  let now = clock.now().getTime();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  const tick = () => {
    now = clock.now().getTime();
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe: (onChange) => {
      listeners.add(onChange);
      if (timer === null) {
        tick();
        timer = setInterval(tick, intervalMs);
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0 && timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    getSnapshot: () => now,
    getServerSnapshot: () => null,
  };
}

/**
 * The current time in milliseconds, refreshed every `intervalMs`. Goes through the kernel `Clock`
 * port so tests inject a `FixedClock`. Returns `null` on the server and during hydration.
 */
export function useTicker(intervalMs: number, clock: Clock = systemClock): number | null {
  const [store] = useState(() => createTickStore(clock, intervalMs));
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}
