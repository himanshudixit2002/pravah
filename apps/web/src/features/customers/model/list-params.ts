import { type ListCustomersInput } from '@pravah/customers';

/**
 * The customer list's state lives in the URL (`?q=sharma&type=b2b&segment=<id>`), so a filtered
 * list can be shared and restored with Back. The page reads it on the server and queries the
 * module; the filter controls write it back through `useTableUrl`.
 */
export const CUSTOMER_FILTER_KEYS = ['segment', 'tag', 'type', 'linked'] as const;
export type CustomerFilterKey = (typeof CUSTOMER_FILTER_KEYS)[number];

export const CUSTOMER_TYPES = ['b2b', 'b2c'] as const;
export type CustomerTypeFilter = (typeof CUSTOMER_TYPES)[number];

export const LINK_FILTERS = ['linked', 'unlinked'] as const;
export type LinkFilter = (typeof LINK_FILTERS)[number];

export const CUSTOMER_PAGE_SIZE = 25;
/** A segment view shows the module's preview: the count plus up to this many customers. */
export const SEGMENT_SAMPLE_SIZE = 50;

export interface CustomerListParams {
  readonly q: string;
  readonly segmentId: string | null;
  readonly tag: string | null;
  readonly type: CustomerTypeFilter | null;
  readonly linked: LinkFilter | null;
  readonly cursor: string | null;
}

type SearchRecord = Readonly<Record<string, string | readonly string[] | undefined>>;

function first(record: SearchRecord, key: string): string | null {
  const value = record[key];
  const raw = typeof value === 'string' ? value : value?.[0];
  const trimmed = raw?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function oneOf<T extends string>(values: readonly T[], raw: string | null): T | null {
  return raw !== null && (values as readonly string[]).includes(raw) ? (raw as T) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Unknown or malformed values are dropped, so a hand-edited URL never breaks the page. */
export function readCustomerListParams(record: SearchRecord): CustomerListParams {
  const segment = first(record, 'segment');
  const tag = first(record, 'tag');
  return {
    q: (first(record, 'q') ?? '').slice(0, 100),
    segmentId: segment !== null && UUID.test(segment) ? segment : null,
    tag: tag === null ? null : tag.toLowerCase().slice(0, 40),
    type: oneOf(CUSTOMER_TYPES, first(record, 'type')),
    linked: oneOf(LINK_FILTERS, first(record, 'linked')),
    cursor: first(record, 'cursor'),
  };
}

/** The module's list input for these params (segment views use the segment preview instead). */
export function toListCustomersInput(params: CustomerListParams): ListCustomersInput {
  return {
    limit: CUSTOMER_PAGE_SIZE,
    ...(params.q ? { search: params.q } : {}),
    ...(params.tag ? { tags: [params.tag] } : {}),
    ...(params.type ? { isB2b: params.type === 'b2b' } : {}),
    ...(params.linked ? { linked: params.linked === 'linked' } : {}),
    ...(params.cursor ? { cursor: params.cursor } : {}),
  };
}

export function isFiltered(params: CustomerListParams): boolean {
  return (
    params.q !== '' ||
    params.segmentId !== null ||
    params.tag !== null ||
    params.type !== null ||
    params.linked !== null
  );
}
