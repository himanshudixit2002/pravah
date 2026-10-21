import { type SupabaseClient } from '@supabase/supabase-js';

/** What a query or RPC resolves to. `data` is untyped on purpose: rows are validated with Zod. */
export interface SupabaseResponse {
  readonly data: unknown;
  readonly error: {
    readonly message: string;
    readonly code?: string;
    readonly details?: string;
  } | null;
  readonly count?: number | null;
}

export interface SupabaseFilter extends PromiseLike<SupabaseResponse> {
  select(columns?: string, options?: { count?: 'exact'; head?: boolean }): SupabaseFilter;
  eq(column: string, value: unknown): SupabaseFilter;
  in(column: string, values: readonly unknown[]): SupabaseFilter;
  is(column: string, value: null | boolean): SupabaseFilter;
  lte(column: string, value: unknown): SupabaseFilter;
  gt(column: string, value: unknown): SupabaseFilter;
  or(filters: string): SupabaseFilter;
  order(column: string, options?: { ascending?: boolean }): SupabaseFilter;
  limit(count: number): SupabaseFilter;
  maybeSingle(): PromiseLike<SupabaseResponse>;
}

export interface SupabaseTable {
  select(columns?: string, options?: { count?: 'exact'; head?: boolean }): SupabaseFilter;
  insert(rows: unknown): SupabaseFilter;
  update(values: Record<string, unknown>): SupabaseFilter;
  upsert(rows: unknown, options?: { onConflict?: string }): SupabaseFilter;
  delete(): SupabaseFilter;
}

/**
 * The slice of supabase-js the adapters use. Narrowing the surface keeps the adapters typed without the
 * generated database types, and lets tests drive them with a scripted fake.
 */
export interface SupabaseLike {
  from(table: string): SupabaseTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SupabaseResponse>;
}

/** The real client is structurally richer than `SupabaseLike`; this is the one place that bridges them. */
export function asSupabaseLike(client: SupabaseClient): SupabaseLike {
  const bridge: unknown = client;
  return bridge as SupabaseLike;
}

export const TABLES = {
  pushTokens: 'push_tokens',
  notifications: 'notifications',
  preferences: 'notification_preferences',
  deliveries: 'notification_deliveries',
} as const;

export const FUNCTIONS = {
  enqueue: 'notifications_enqueue',
  markRead: 'notifications_mark_read',
  markAllRead: 'notifications_mark_all_read',
  unreadCount: 'notifications_unread_count',
  registerPushToken: 'notifications_register_push_token',
  unregisterPushToken: 'notifications_unregister_push_token',
  due: 'notifications_due',
  memberUserIds: 'notifications_member_user_ids',
  userContacts: 'notifications_user_contacts',
  userByContact: 'notifications_user_by_contact',
  customerUsers: 'notifications_customer_users',
} as const;
