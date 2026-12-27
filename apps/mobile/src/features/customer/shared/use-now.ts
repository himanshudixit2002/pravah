import { type Clock } from '@pravah/kernel';
import { useCallback, useSyncExternalStore } from 'react';
import { useContainer } from '@/providers/ContainerProvider';

/**
 * The current time for render code ("expires in", "5 min ago", which tab an expiring voucher sits
 * in). Render must stay pure for the React Compiler, so time arrives as state: one shared ticker
 * per clock and interval reads the container clock and notifies every subscriber.
 */
interface Ticker {
  now: number;
  readonly listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
}

const tickers = new WeakMap<Clock, Map<number, Ticker>>();

function tickerFor(clock: Clock, intervalMs: number): Ticker {
  let byInterval = tickers.get(clock);
  if (byInterval === undefined) {
    byInterval = new Map();
    tickers.set(clock, byInterval);
  }
  let ticker = byInterval.get(intervalMs);
  if (ticker === undefined) {
    ticker = { now: clock.now().getTime(), listeners: new Set(), timer: null };
    byInterval.set(intervalMs, ticker);
  }
  return ticker;
}

/** Epoch milliseconds, refreshed every `intervalMs` while any component shows it. */
export function useNow(intervalMs = 30_000): number {
  const { clock } = useContainer();
  const subscribe = useCallback(
    (onChange: () => void) => {
      const ticker = tickerFor(clock, intervalMs);
      ticker.listeners.add(onChange);
      if (ticker.timer === null) {
        ticker.now = clock.now().getTime();
        ticker.timer = setInterval(() => {
          ticker.now = clock.now().getTime();
          for (const listener of ticker.listeners) listener();
        }, intervalMs);
      }
      return () => {
        ticker.listeners.delete(onChange);
        if (ticker.listeners.size === 0 && ticker.timer !== null) {
          clearInterval(ticker.timer);
          ticker.timer = null;
        }
      };
    },
    [clock, intervalMs],
  );
  const snapshot = useCallback(() => tickerFor(clock, intervalMs).now, [clock, intervalMs]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
