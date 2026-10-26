import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  return onlineManager.subscribe(onChange);
}

function snapshot(): boolean {
  return onlineManager.isOnline();
}

/**
 * Whether the device can reach the network, from TanStack Query's online manager (fed by NetInfo
 * in `bindOnlineManager`), so the banner and paused queries always agree.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
