'use client';

import { useCallback, useState } from 'react';
import { roundCoordinate } from '../model/directory-filters';
import { type GeoPoint } from '../model/types';

export type GeolocationState =
  | { readonly status: 'idle' }
  | { readonly status: 'locating' }
  | { readonly status: 'ready'; readonly point: GeoPoint }
  | { readonly status: 'denied' }
  | { readonly status: 'unavailable' };

/** Coarse is enough to sort shops by distance, and kinder to the battery and to privacy. */
const OPTIONS: PositionOptions = { enableHighAccuracy: false, maximumAge: 10 * 60_000, timeout: 10_000 };

/**
 * Asks for the visitor's location only when they press a button (never on page load: SPEC "ask
 * at a meaningful moment"), rounds it to about a kilometre, and reports refusals so the page can
 * offer a city instead.
 */
export function useGeolocation(): { readonly state: GeolocationState; readonly request: () => Promise<GeoPoint | null> } {
  const [state, setState] = useState<GeolocationState>({ status: 'idle' });
  const request = useCallback(
    () =>
      new Promise<GeoPoint | null>((resolve) => {
        if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
          setState({ status: 'unavailable' });
          resolve(null);
          return;
        }
        setState({ status: 'locating' });
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const point = {
              latitude: roundCoordinate(position.coords.latitude),
              longitude: roundCoordinate(position.coords.longitude),
            };
            setState({ status: 'ready', point });
            resolve(point);
          },
          (error) => {
            setState({ status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable' });
            resolve(null);
          },
          OPTIONS,
        );
      }),
    [],
  );
  return { state, request };
}
