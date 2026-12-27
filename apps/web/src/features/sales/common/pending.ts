import { defineError, type AsyncResult } from '@pravah/kernel';

/**
 * Modules the sales surfaces read that are still being built (README "Wiring status"). Until a
 * module is wired, its gateway answers every call with `MODULE_NOT_CONNECTED`; pages show an honest
 * "arriving in this build" state instead of an empty list that would read as "nothing here".
 */
export const PENDING_MODULES = [
  'sales',
  'orders-fulfillment',
  'payments',
  'rewards',
  'engagement',
] as const;
export type PendingModule = (typeof PENDING_MODULES)[number];

export const MODULE_NOT_CONNECTED = 'MODULE_NOT_CONNECTED';

/** The error a not-yet-wired gateway returns; `details.module` names the module. */
export const ModuleNotConnected = defineError(
  MODULE_NOT_CONNECTED,
  'This module is not wired into the web app yet',
);

/** What a page loader returns for data behind a gateway: the data, or which module is pending. */
export type Loaded<T> =
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'pending'; readonly module: PendingModule };

export function ready<T>(value: T): Loaded<T> {
  return { status: 'ready', value };
}

export function pending<T>(module: PendingModule): Loaded<T> {
  return { status: 'pending', module };
}

export function isReady<T>(loaded: Loaded<T>): loaded is { status: 'ready'; value: T } {
  return loaded.status === 'ready';
}

/** A gateway method of a module that is not wired: it always fails with `MODULE_NOT_CONNECTED`. */
export function notConnected(module: PendingModule) {
  return <T>(): AsyncResult<T> =>
    Promise.resolve({ ok: false, error: ModuleNotConnected({ module }) });
}

/** Every gateway says whether it is backed by its module; pages branch on it before reading. */
export interface Gateway {
  readonly module: PendingModule;
  readonly connected: boolean;
}
