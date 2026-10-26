import { Money as MoneyValue } from '@pravah/kernel';

// Plain values shared by the server-rendered catalog and the client demos. They must not live in
// the 'use client' demos module: a server module that imports a non-component value from a client
// module receives a client reference, so `PLAYGROUND_TODAY.getTime()` or `money(...)` would throw
// while any server page imports `@pravah/ui-web`.

/** Deterministic "today" so the playground renders identically on every visit. */
export const PLAYGROUND_TODAY = new Date(2026, 9, 21);

/** An INR amount for the playground from minor units (paise). */
export const money = (minor: number) => MoneyValue.of(minor, 'INR');

/** A file of the given size, name and type for the upload demos. */
export function sampleFile(name: string, size: number, type: string): File {
  return new File([new Uint8Array(size)], name, { type });
}
