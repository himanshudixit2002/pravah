import { defineError } from '@pravah/kernel';
import { DomainFailure } from '@/lib/errors';

/**
 * The module behind an action is not connected in this build. Screens hide or disable such
 * actions; this is the safety net a query or mutation throws if one is reached anyway.
 */
export const NotConnected = defineError(
  'BUSINESS_NOT_CONNECTED',
  'This feature is not connected in this build',
);

/** Returns the service, or throws a translated `BUSINESS_NOT_CONNECTED` failure. */
export function requireService<T>(service: T | null, module: string): T {
  if (service === null) throw new DomainFailure(NotConnected({ module }));
  return service;
}
