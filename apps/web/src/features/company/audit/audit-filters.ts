import { type AuditFilterInput } from '@pravah/audit';

/**
 * The audit page keeps its filters in the URL (`?action=invoice.&actor=user&from=2026-10-01`) so a
 * filtered log can be shared and exported as shown. Dates are calendar days in the organization's
 * time zone; the audit module wants instants (`from` inclusive, `to` exclusive).
 */
export const ACTOR_TYPES = ['user', 'service', 'system'] as const;
export type ActorTypeFilter = (typeof ACTOR_TYPES)[number];

export interface AuditFilterValues {
  readonly action: string;
  readonly subject: string;
  readonly actor: ActorTypeFilter | '';
  readonly from: string;
  readonly to: string;
  readonly cursor: string;
}

export const AUDIT_PAGE_SIZE = 50;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ACTION = /^[a-z][a-z0-9_.]*$/;
const SUBJECT = /^[a-z][a-z0-9_]*$/;

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

function first(params: Params, key: string): string {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

/** Wall-clock offset of a zone at an instant, in milliseconds (IST is +19 800 000). */
function offsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((candidate) => candidate.type === type)?.value ?? 0);
  const wall = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return wall - instant;
}

/** Midnight at the start of `day` (YYYY-MM-DD) in `timeZone`, as an ISO instant. */
export function zonedDayStart(day: string, timeZone: string, addDays = 0): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const guess = Date.UTC(year, month - 1, date + addDays);
  return new Date(guess - offsetMs(guess, timeZone)).toISOString();
}

/** Reads the URL; anything malformed is ignored rather than failing the page. */
export function readAuditFilters(params: Params): AuditFilterValues {
  const action = first(params, 'action').toLowerCase();
  const subject = first(params, 'subject').toLowerCase();
  const actor = first(params, 'actor');
  const from = first(params, 'from');
  const to = first(params, 'to');
  return {
    action: ACTION.test(action) ? action : '',
    subject: SUBJECT.test(subject) ? subject : '',
    actor: (ACTOR_TYPES as readonly string[]).includes(actor) ? (actor as ActorTypeFilter) : '',
    from: DAY.test(from) ? from : '',
    to: DAY.test(to) ? to : '',
    cursor: first(params, 'cursor'),
  };
}

/**
 * The audit module's filter. An action ending in "." (or without a dot) is a prefix ("invoice."
 * matches every invoice action); a full "subject.verb" matches exactly.
 */
export function toAuditFilter(
  values: AuditFilterValues,
  timeZone: string,
): Omit<AuditFilterInput, 'limit' | 'cursor'> {
  const exact = values.action.includes('.') && !values.action.endsWith('.');
  return {
    ...(values.action ? (exact ? { action: values.action } : { actionPrefix: values.action }) : {}),
    ...(values.subject ? { subjectType: values.subject } : {}),
    ...(values.actor ? { actorType: values.actor } : {}),
    ...(values.from ? { from: zonedDayStart(values.from, timeZone) } : {}),
    ...(values.to ? { to: zonedDayStart(values.to, timeZone, 1) } : {}),
  };
}

/** Query string for a filter change: filters reset the cursor; empty values leave the URL. */
export function auditSearch(values: Partial<AuditFilterValues>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  params.sort();
  return params.toString();
}
