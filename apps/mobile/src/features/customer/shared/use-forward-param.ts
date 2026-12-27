import { isUuid } from '@pravah/kernel';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';

/**
 * Notification taps and links reach a tab with an id parameter (`/wallet?voucherId=…`, the shell's
 * `routeForTarget`); the tab forwards to the detail screen once and clears the parameter, so going
 * back lands on the tab itself.
 */
export function useForwardParam(name: string, value: unknown, toHref: (id: string) => Href): void {
  const router = useRouter();
  const id = typeof value === 'string' && isUuid(value) ? value : null;
  const destination = useRef(toHref);
  useEffect(() => {
    destination.current = toHref;
  });
  useEffect(() => {
    if (id === null) return;
    router.setParams({ [name]: undefined });
    router.push(destination.current(id));
  }, [id, name, router]);
}
