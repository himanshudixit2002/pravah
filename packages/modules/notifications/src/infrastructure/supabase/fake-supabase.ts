import { systemClock, type Clock } from '@pravah/kernel';
import {
  FUNCTIONS,
  TABLES,
  type SupabaseFilter,
  type SupabaseLike,
  type SupabaseResponse,
  type SupabaseTable,
} from './client';

type Row = Record<string, unknown>;
type Predicate = (row: Row) => boolean;
type Operation = 'select' | 'insert' | 'update' | 'upsert' | 'delete';

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value.toString();
  }
  return JSON.stringify(value);
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = asString(a);
  const sb = asString(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Parses PostgREST's `or` syntax far enough for keyset cursors: `a.lt.X,and(a.eq.X,b.lt.Y)`. */
function parseOr(filters: string): Predicate {
  const terms = splitTopLevel(filters).map(parseTerm);
  return (row) => terms.some((t) => t(row));
}

function splitTopLevel(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      out.push(current);
      current = '';
    } else current += ch;
  }
  if (current) out.push(current);
  return out;
}

function parseTerm(term: string): Predicate {
  if (term.startsWith('and(') && term.endsWith(')')) {
    const inner = splitTopLevel(term.slice(4, -1)).map(parseTerm);
    return (row) => inner.every((t) => t(row));
  }
  const first = term.indexOf('.');
  const second = term.indexOf('.', first + 1);
  const column = term.slice(0, first);
  const op = term.slice(first + 1, second);
  const value = term.slice(second + 1);
  switch (op) {
    case 'eq':
      return (row) => asString(row[column]) === value;
    case 'lt':
      return (row) => compare(row[column], value) < 0;
    case 'gt':
      return (row) => compare(row[column], value) > 0;
    case 'lte':
      return (row) => compare(row[column], value) <= 0;
    case 'gte':
      return (row) => compare(row[column], value) >= 0;
    default:
      throw new Error(`FakeSupabase: unsupported or() operator ${op}`);
  }
}

class FakeFilter implements SupabaseFilter {
  private readonly predicates: Predicate[] = [];
  private readonly orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private returning = false;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
    private readonly operation: Operation,
    private readonly payload: unknown = null,
    private readonly onConflict: string[] = [],
  ) {}

  select(): SupabaseFilter {
    this.returning = true;
    return this;
  }

  eq(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => asString(row[column]) === asString(value));
    return this;
  }

  in(column: string, values: readonly unknown[]): SupabaseFilter {
    const wanted = new Set(values.map(asString));
    this.predicates.push((row) => wanted.has(asString(row[column])));
    return this;
  }

  is(column: string, value: null | boolean): SupabaseFilter {
    this.predicates.push((row) => (row[column] ?? null) === value);
    return this;
  }

  lte(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => compare(row[column], value) <= 0);
    return this;
  }

  gt(column: string, value: unknown): SupabaseFilter {
    this.predicates.push((row) => compare(row[column], value) > 0);
    return this;
  }

  or(filters: string): SupabaseFilter {
    this.predicates.push(parseOr(filters));
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): SupabaseFilter {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }

  limit(count: number): SupabaseFilter {
    this.limitCount = count;
    return this;
  }

  async maybeSingle(): Promise<SupabaseResponse> {
    const result = await this.execute();
    const rows = Array.isArray(result.data) ? result.data : [];
    return { data: rows[0] ?? null, error: null };
  }

  then<R1 = SupabaseResponse, R2 = never>(
    onFulfilled?: ((value: SupabaseResponse) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.execute().then(onFulfilled, onRejected);
  }

  private matches(row: Row): boolean {
    return this.predicates.every((p) => p(row));
  }

  private execute(): Promise<SupabaseResponse> {
    const rows = this.db.table(this.table);
    switch (this.operation) {
      case 'select': {
        let out = rows.filter((r) => this.matches(r));
        for (const order of [...this.orders].reverse()) {
          out = [...out].sort(
            (a, b) => compare(a[order.column], b[order.column]) * (order.ascending ? 1 : -1),
          );
        }
        if (this.limitCount !== null) out = out.slice(0, this.limitCount);
        return Promise.resolve({ data: out.map((r) => ({ ...r })), error: null });
      }
      case 'insert': {
        for (const row of asRows(this.payload)) rows.push({ ...row });
        return Promise.resolve({ data: null, error: null });
      }
      case 'upsert': {
        for (const row of asRows(this.payload)) {
          const index = rows.findIndex((r) =>
            this.onConflict.every((c) => asString(r[c]) === asString(row[c])),
          );
          if (index >= 0) rows[index] = { ...rows[index], ...row };
          else rows.push({ ...row });
        }
        return Promise.resolve({ data: null, error: null });
      }
      case 'update': {
        const values = this.payload as Row;
        const touched: Row[] = [];
        rows.forEach((row, index) => {
          if (!this.matches(row)) return;
          rows[index] = { ...row, ...values };
          touched.push(rows[index] ?? row);
        });
        return Promise.resolve({ data: this.returning ? touched : null, error: null });
      }
      case 'delete': {
        const removed = rows.filter((r) => this.matches(r));
        this.db.replace(
          this.table,
          rows.filter((r) => !this.matches(r)),
        );
        for (const r of removed) this.db.cascadeDelete(this.table, r);
        return Promise.resolve({ data: this.returning ? removed : null, error: null });
      }
    }
  }
}

function asRows(payload: unknown): Row[] {
  return Array.isArray(payload) ? (payload as Row[]) : [payload as Row];
}

export interface FakeSupabaseOptions {
  readonly clock?: Clock;
}

/**
 * In-memory stand-in for supabase-js over this module's tables and SQL functions. It reproduces the
 * query semantics the adapters rely on (filters, keyset `or`, ordering, upsert, returning) and the
 * behaviour of each `notifications_*` function, so adapter tests exercise real argument mapping and
 * row parsing without Postgres. Not a general PostgREST emulator.
 */
export class FakeSupabase implements SupabaseLike {
  private readonly tables = new Map<string, Row[]>();
  readonly outbox: Row[] = [];
  private currentUser: string | null = null;
  private readonly clock: Clock;

  constructor(options: FakeSupabaseOptions = {}) {
    this.clock = options.clock ?? systemClock;
  }

  /** Simulates `auth.uid()` for the user-scoped SQL functions. */
  authenticateAs(userId: string | null): void {
    this.currentUser = userId;
  }

  table(name: string): Row[] {
    let rows = this.tables.get(name);
    if (!rows) {
      rows = [];
      this.tables.set(name, rows);
    }
    return rows;
  }

  replace(name: string, rows: Row[]): void {
    this.tables.set(name, rows);
  }

  seed(name: string, rows: readonly Row[]): void {
    this.table(name).push(...rows.map((r) => ({ ...r })));
  }

  /** `notification_deliveries.notification_id` cascades like the foreign key does. */
  cascadeDelete(table: string, row: Row): void {
    if (table !== TABLES.notifications) return;
    this.replace(
      TABLES.deliveries,
      this.table(TABLES.deliveries).filter((d) => d.notification_id !== row.id),
    );
  }

  from(table: string): SupabaseTable {
    return {
      select: () => new FakeFilter(this, table, 'select'),
      insert: (rows) => new FakeFilter(this, table, 'insert', rows),
      update: (values) => new FakeFilter(this, table, 'update', values),
      upsert: (rows, options) =>
        new FakeFilter(this, table, 'upsert', rows, (options?.onConflict ?? 'id').split(',')),
      delete: () => new FakeFilter(this, table, 'delete'),
    };
  }

  rpc(fn: string, args: Record<string, unknown> = {}): PromiseLike<SupabaseResponse> {
    try {
      return Promise.resolve({ data: this.call(fn, args), error: null });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return Promise.resolve({ data: null, error: { message, code: 'P0001' } });
    }
  }

  private now(): string {
    return this.clock.now().toISOString();
  }

  private requireUser(): string {
    if (!this.currentUser) throw new Error('UNAUTHENTICATED: sign in');
    return this.currentUser;
  }

  private call(fn: string, a: Record<string, unknown>): unknown {
    switch (fn) {
      case FUNCTIONS.enqueue:
        return this.enqueue(a);
      case FUNCTIONS.markRead: {
        const user = this.requireUser();
        const ids = new Set((a.p_ids as string[]).map(asString));
        let count = 0;
        for (const row of this.table(TABLES.notifications)) {
          if (row.user_id === user && ids.has(asString(row.id)) && row.read_at == null) {
            row.read_at = this.now();
            count += 1;
          }
        }
        return count;
      }
      case FUNCTIONS.markAllRead: {
        const user = this.requireUser();
        let count = 0;
        for (const row of this.table(TABLES.notifications)) {
          if (
            row.user_id === user &&
            row.read_at == null &&
            asString(row.visible_at) <= this.now()
          ) {
            row.read_at = this.now();
            count += 1;
          }
        }
        return count;
      }
      case FUNCTIONS.unreadCount: {
        const user = this.requireUser();
        return this.table(TABLES.notifications).filter(
          (row) =>
            row.user_id === user && row.read_at == null && asString(row.visible_at) <= this.now(),
        ).length;
      }
      case FUNCTIONS.registerPushToken: {
        const user = this.requireUser();
        const rows = this.table(TABLES.pushTokens);
        const existing = rows.find((r) => r.token === a.p_token);
        const row: Row = existing
          ? {
              ...existing,
              user_id: user,
              platform: a.p_platform,
              device_id: a.p_device_id ?? null,
              app_version: a.p_app_version ?? null,
              last_seen_at: this.now(),
              invalidated_at: null,
            }
          : {
              id: a.p_id,
              user_id: user,
              token: a.p_token,
              platform: a.p_platform,
              device_id: a.p_device_id ?? null,
              app_version: a.p_app_version ?? null,
              last_seen_at: this.now(),
              invalidated_at: null,
              created_at: this.now(),
            };
        if (existing) rows[rows.indexOf(existing)] = row;
        else rows.push(row);
        return { ...row };
      }
      case FUNCTIONS.unregisterPushToken: {
        const user = this.requireUser();
        const row = this.table(TABLES.pushTokens).find(
          (r) => r.token === a.p_token && r.user_id === user && r.invalidated_at == null,
        );
        if (!row) return false;
        row.invalidated_at = this.now();
        return true;
      }
      case FUNCTIONS.due: {
        const deliveries = this.table(TABLES.deliveries);
        const isDue = (n: Row) =>
          deliveries.some(
            (d) =>
              d.notification_id === n.id &&
              d.status === 'queued' &&
              (n.scheduled_for != null
                ? asString(n.scheduled_for) <= asString(a.p_now)
                : Number(d.attempts) > 0),
          );
        return this.table(TABLES.notifications)
          .filter((n) => n.batch_id == null && isDue(n))
          .sort((x, y) => compare(x.visible_at, y.visible_at))
          .slice(0, Number(a.p_limit))
          .map((r) => ({ ...r }));
      }
      case FUNCTIONS.memberUserIds:
        return this.table('members')
          .filter(
            (m) =>
              m.organization_id === a.p_org &&
              ((m.permissions as string[]).includes('*') ||
                (m.permissions as string[]).includes(asString(a.p_permission))),
          )
          .map((m) => ({ user_id: m.user_id }));
      case FUNCTIONS.userByContact: {
        const email = asString(a.p_email).toLowerCase();
        const phone = asString(a.p_phone);
        const user = this.table('auth_users').find(
          (u) =>
            (email !== '' && asString(u.email).toLowerCase() === email) ||
            (phone !== '' && asString(u.phone) === phone),
        );
        return user ? user.id : null;
      }
      case FUNCTIONS.userContacts: {
        const wanted = new Set((a.p_user_ids as string[]).map(asString));
        return this.table('auth_users')
          .filter((u) => wanted.has(asString(u.id)))
          .map((u) => ({
            user_id: u.id,
            email: u.email ?? null,
            phone: u.phone ?? null,
            locale: u.locale ?? null,
            timezone: u.timezone ?? null,
          }));
      }
      case FUNCTIONS.customerUsers: {
        if (!this.tables.has('customers')) return [];
        const wanted = new Set((a.p_customer_ids as string[]).map(asString));
        return this.table('customers')
          .filter((c) => wanted.has(asString(c.id)) && c.user_id != null)
          .map((c) => ({ customer_id: c.id, user_id: c.user_id }));
      }
      default:
        throw new Error(`FakeSupabase: unknown function ${fn}`);
    }
  }

  private enqueue(a: Record<string, unknown>): unknown {
    const notifications = this.table(TABLES.notifications);
    const deliveries = this.table(TABLES.deliveries);
    if (a.p_dedupe_key != null && a.p_dedupe_since != null) {
      const existing = notifications
        .filter(
          (n) =>
            n.user_id === a.p_user_id &&
            n.dedupe_key === a.p_dedupe_key &&
            asString(n.created_at) >= asString(a.p_dedupe_since),
        )
        .sort((x, y) => compare(y.created_at, x.created_at))[0];
      if (existing) {
        return {
          notification: { ...existing },
          deliveries: deliveries
            .filter((d) => d.notification_id === existing.id)
            .map((d) => ({ ...d })),
          deduplicated: true,
        };
      }
    }
    const created = asString(a.p_created_at);
    const notification: Row = {
      id: a.p_id,
      user_id: a.p_user_id,
      organization_id: a.p_organization_id ?? null,
      template_key: a.p_template_key,
      template_version: a.p_template_version,
      category: a.p_category,
      title: a.p_title,
      body: a.p_body,
      deep_link: a.p_deep_link ?? null,
      data: a.p_data ?? {},
      read_at: null,
      created_at: created,
      scheduled_for: a.p_scheduled_for ?? null,
      dedupe_key: a.p_dedupe_key ?? null,
      batch_id: null,
      visible_at: a.p_scheduled_for ?? created,
    };
    notifications.push(notification);
    const rows = (a.p_deliveries as Row[]).map((d) => ({
      id: d.id,
      notification_id: a.p_id,
      channel: d.channel,
      provider: d.provider,
      recipient: d.recipient ?? null,
      provider_message_id: null,
      status: d.status,
      error: null,
      attempts: 0,
      sent_at: d.status === 'delivered' ? created : null,
      receipt_checked_at: null,
      created_at: created,
    }));
    deliveries.push(...rows);
    this.outbox.push({
      name: 'NotificationDispatched',
      payload: {
        notificationId: a.p_id,
        userId: a.p_user_id,
        templateKey: a.p_template_key,
        channels: [...new Set(rows.map((r) => r.channel))],
        at: created,
      },
      correlation_id: a.p_correlation_id,
      causation_id: a.p_causation_id ?? null,
    });
    return {
      notification: { ...notification },
      deliveries: rows.map((r) => ({ ...r })),
      deduplicated: false,
    };
  }
}
