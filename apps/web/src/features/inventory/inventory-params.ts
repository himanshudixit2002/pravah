import { MOVEMENT_TYPES, TRANSFER_STATUSES, type MovementType, type TransferStatus } from '@pravah/inventory';

/**
 * URL state of the inventory screens (`?location=…&q=…&low=1`), read by the Server Components and
 * written by the toolbars through the shell's `useTableUrl`.
 */
type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function first(params: SearchParams, key: string): string | null {
  const value = params[key];
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
  return raw === '' ? null : raw;
}

function uuid(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value : null;
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

export interface StockParams {
  readonly locationId: string | null;
  readonly search: string;
  readonly lowOnly: boolean;
}

export function readStockParams(params: SearchParams): StockParams {
  return {
    locationId: uuid(first(params, 'location')),
    search: (first(params, 'q') ?? '').slice(0, 100),
    lowOnly: first(params, 'low') === '1',
  };
}

export interface MovementParams {
  readonly locationId: string | null;
  readonly type: MovementType | null;
  /** Calendar days (`2026-10-01`), inclusive. */
  readonly from: string | null;
  readonly to: string | null;
}

export function readMovementParams(params: SearchParams): MovementParams {
  const from = first(params, 'from');
  const to = first(params, 'to');
  return {
    locationId: uuid(first(params, 'location')),
    type: oneOf(first(params, 'type'), MOVEMENT_TYPES),
    from: from !== null && ISO_DAY.test(from) ? from : null,
    to: to !== null && ISO_DAY.test(to) ? to : null,
  };
}

export interface TransferParams {
  readonly status: TransferStatus | null;
  readonly locationId: string | null;
}

export function readTransferParams(params: SearchParams): TransferParams {
  return {
    status: oneOf(first(params, 'status'), TRANSFER_STATUSES),
    locationId: uuid(first(params, 'location')),
  };
}

/** Days ahead the expiring-batches report looks (the organization's alert window when absent). */
export function readDays(params: SearchParams): number | null {
  const raw = first(params, 'days');
  const days = raw === null ? Number.NaN : Number(raw);
  return Number.isInteger(days) && days >= 0 && days <= 3650 ? days : null;
}

/** A canonical query string (sorted, empty values left out) for re-keying and "load more". */
export function queryStringOf(values: Readonly<Record<string, string | null | boolean>>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === false || value === '') continue;
    query.set(key, value === true ? '1' : value);
  }
  query.sort();
  return query.toString();
}
