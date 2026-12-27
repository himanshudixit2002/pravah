import 'server-only';
import { connection } from 'next/server';
import { getPlatform } from './platform';

/**
 * "Now" for a render, from the platform clock. `connection()` first marks the render as request
 * time, so the value is never frozen into a prerendered shell (Cache Components rule).
 */
export async function requestNow(): Promise<Date> {
  await connection();
  return getPlatform().clock.now();
}
