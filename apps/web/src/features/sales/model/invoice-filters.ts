import { type ListInvoicesInput } from './inputs';
import { INVOICE_STATUSES, type InvoiceStatus } from './types';

/**
 * The invoice list's state in the URL (`?status=overdue,partially_paid&from=2026-10-01&q=sharma`):
 * shareable, restored by Back, read by the page on the server and written by the filter controls.
 */
export const INVOICE_FILTER_KEYS = ['status', 'from', 'to', 'customer', 'kind'] as const;
export const INVOICE_PAGE_SIZE = 25;

export const INVOICE_KINDS = ['invoice', 'proforma'] as const;
export type InvoiceKindFilter = (typeof INVOICE_KINDS)[number];

export interface InvoiceListParams {
  readonly q: string;
  readonly statuses: readonly InvoiceStatus[];
  /** ISO dates (YYYY-MM-DD) in the organization's time zone, inclusive. */
  readonly from: string | null;
  readonly to: string | null;
  readonly customerId: string | null;
  readonly kind: InvoiceKindFilter | null;
  readonly cursor: string | null;
}

type SearchRecord = Readonly<Record<string, string | readonly string[] | undefined>>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function first(record: SearchRecord, key: string): string | null {
  const value = record[key];
  const raw = typeof value === 'string' ? value : value?.[0];
  const trimmed = raw?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function isStatus(value: string): value is InvoiceStatus {
  return (INVOICE_STATUSES as readonly string[]).includes(value);
}

function validDate(value: string | null): string | null {
  if (value === null || !ISO_DATE.test(value)) return null;
  return Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? null : value;
}

/** Unknown values are dropped, so a hand-edited URL never breaks the page. */
export function readInvoiceListParams(record: SearchRecord): InvoiceListParams {
  const statuses = (first(record, 'status') ?? '')
    .split(',')
    .map((status) => status.trim())
    .filter(isStatus);
  const customer = first(record, 'customer');
  const kind = first(record, 'kind');
  return {
    q: (first(record, 'q') ?? '').slice(0, 100),
    statuses: [...new Set(statuses)],
    from: validDate(first(record, 'from')),
    to: validDate(first(record, 'to')),
    customerId: customer !== null && UUID.test(customer) ? customer : null,
    kind: kind === 'invoice' || kind === 'proforma' ? kind : null,
    cursor: first(record, 'cursor'),
  };
}

/** The status filter as it goes back into the URL (`null` removes it). */
export function writeStatuses(statuses: readonly InvoiceStatus[]): string | null {
  return statuses.length === 0 ? null : statuses.join(',');
}

/** Toggles one status chip in a multi-status filter. */
export function toggleStatus(
  current: readonly InvoiceStatus[],
  status: InvoiceStatus,
): InvoiceStatus[] {
  return current.includes(status)
    ? current.filter((candidate) => candidate !== status)
    : INVOICE_STATUSES.filter((candidate) => candidate === status || current.includes(candidate));
}

/**
 * Start of `from` and end of `to` in the organization's time zone, as instants. India has no
 * daylight saving, so the zone's offset is fixed; other zones use their offset on that date.
 */
export function dayBoundary(date: string, edge: 'start' | 'end', timeZone: string): string {
  const time = edge === 'start' ? '00:00:00.000' : '23:59:59.999';
  const naive = new Date(`${date}T${time}Z`);
  const offsetMinutes = zoneOffsetMinutes(naive, timeZone);
  return new Date(naive.getTime() - offsetMinutes * 60_000).toISOString();
}

/** The zone's UTC offset at an instant, in minutes (330 for Asia/Kolkata). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The sales module's list input for these params. */
export function toListInvoicesInput(
  params: InvoiceListParams,
  timeZone = 'Asia/Kolkata',
): ListInvoicesInput {
  return {
    limit: INVOICE_PAGE_SIZE,
    ...(params.cursor ? { cursor: params.cursor } : {}),
    ...(params.statuses.length > 0 ? { statuses: [...params.statuses] } : {}),
    ...(params.customerId ? { customerId: params.customerId } : {}),
    ...(params.kind ? { isProforma: params.kind === 'proforma' } : {}),
    ...(params.from ? { issuedFrom: dayBoundary(params.from, 'start', timeZone) } : {}),
    ...(params.to ? { issuedTo: dayBoundary(params.to, 'end', timeZone) } : {}),
    ...(params.q ? { search: params.q } : {}),
  };
}

export function isFiltered(params: InvoiceListParams): boolean {
  return (
    params.q !== '' ||
    params.statuses.length > 0 ||
    params.from !== null ||
    params.to !== null ||
    params.customerId !== null ||
    params.kind !== null
  );
}
