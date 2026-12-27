import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { useContainer } from '@/providers/ContainerProvider';
import { type Coordinates } from '../data/marketplace';

/** Where the location permission stands; the prompt only appears when the customer asks. */
export type LocationAccess = 'checking' | 'undetermined' | 'granted' | 'denied' | 'blocked';

export interface NearbyLocation {
  readonly access: LocationAccess;
  /** Rounded to about 100 m: enough for "near you", no more precise than needed. */
  readonly coords: Coordinates | null;
  readonly locating: boolean;
  readonly request: () => Promise<void>;
}

function rounded(position: Location.LocationObject): Coordinates {
  return {
    latitude: Math.round(position.coords.latitude * 1000) / 1000,
    longitude: Math.round(position.coords.longitude * 1000) / 1000,
  };
}

function accessOf(response: Location.LocationPermissionResponse): LocationAccess {
  if (response.granted) return 'granted';
  if (response.status === Location.PermissionStatus.UNDETERMINED) return 'undetermined';
  return response.canAskAgain ? 'denied' : 'blocked';
}

/**
 * The customer's rough location for "nearby businesses". Checking never prompts; `request` shows
 * the system dialog, so the screen asks only after the customer taps "Show businesses near me".
 */
export function useNearbyLocation(): NearbyLocation {
  const container = useContainer();
  const [access, setAccess] = useState<LocationAccess>('checking');
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);

  const locate = useCallback(async () => {
    setLocating(true);
    try {
      const position =
        (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      setCoords(rounded(position));
    } catch (error) {
      container.logger.warn('location unavailable', { reason: String(error) });
    } finally {
      setLocating(false);
    }
  }, [container]);

  useEffect(() => {
    let active = true;
    void Location.getForegroundPermissionsAsync().then((response) => {
      if (!active) return;
      const next = accessOf(response);
      setAccess(next);
      if (next === 'granted') void locate();
    });
    return () => {
      active = false;
    };
  }, [locate]);

  const request = useCallback(async () => {
    const response = await Location.requestForegroundPermissionsAsync();
    const next = accessOf(response);
    setAccess(next);
    if (next === 'granted') await locate();
  }, [locate]);

  return { access, coords, locating, request };
}
