import 'server-only';
import { INDIAN_STATE_CODES } from '@pravah/tax';

export interface StateOption {
  readonly value: string;
  readonly label: string;
}

/**
 * GST state codes for place-of-supply and address pickers ("27 · Maharashtra"). Built on the
 * server from the tax module's table and passed down, so client bundles stay free of it.
 */
export function indianStateOptions(): StateOption[] {
  return Object.entries(INDIAN_STATE_CODES)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, name]) => ({ value: code, label: `${code} · ${name}` }));
}
