import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useContainer } from '../providers/ContainerProvider';

/**
 * Supabase Realtime behind a small port: screens subscribe to row changes of one table (RLS
 * decides which rows the user receives) and the subscription follows the component's lifetime.
 */

export type RealtimeEvent = 'INSERT' | 'UPDATE' | 'DELETE';

export interface RealtimeSubscription {
  readonly table: string;
  readonly schema?: string;
  /** Defaults to every event. */
  readonly event?: RealtimeEvent | '*';
  /** PostgREST-style filter, e.g. `organization_id=eq.<uuid>`. */
  readonly filter?: string;
}

export interface RealtimeChange {
  readonly event: RealtimeEvent;
  readonly table: string;
  readonly newRow: Readonly<Record<string, unknown>> | null;
  readonly oldRow: Readonly<Record<string, unknown>> | null;
}

export interface RealtimeSource {
  subscribe(spec: RealtimeSubscription, onChange: (change: RealtimeChange) => void): () => void;
}

/** The part of a supabase-js channel this adapter drives. */
export interface ChannelLike {
  on(
    type: 'postgres_changes',
    filter: { event: string; schema: string; table: string; filter?: string },
    callback: (payload: unknown) => void,
  ): ChannelLike;
  subscribe(): unknown;
}

export interface RealtimeClientLike {
  channel(name: string): ChannelLike;
  removeChannel(channel: ChannelLike): unknown;
}

/**
 * What the adapter accepts: a real `SupabaseClient` or a `RealtimeClientLike`. The `never`
 * parameters let a real client in without TypeScript expanding its channel generics (the same
 * technique as identity-access's `IdentityClient`).
 */
export interface RealtimeCapableClient {
  channel(name: never): unknown;
  removeChannel(channel: never): unknown;
}

function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  return value === 'INSERT' || value === 'UPDATE' || value === 'DELETE';
}

function asRow(value: unknown): Readonly<Record<string, unknown>> | null {
  if (typeof value !== 'object' || value === null) return null;
  return Object.keys(value).length === 0 ? null : (value as Record<string, unknown>);
}

/** Maps a `postgres_changes` payload; anything malformed is dropped rather than half-applied. */
export function toRealtimeChange(payload: unknown): RealtimeChange | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const candidate = payload as Record<string, unknown>;
  const event = candidate.eventType;
  const table = candidate.table;
  if (!isRealtimeEvent(event) || typeof table !== 'string') return null;
  return { event, table, newRow: asRow(candidate.new), oldRow: asRow(candidate.old) };
}

let channelSequence = 0;

export class SupabaseRealtimeSource implements RealtimeSource {
  private readonly client: RealtimeClientLike;

  constructor(client: RealtimeCapableClient) {
    this.client = client as RealtimeClientLike;
  }

  subscribe(spec: RealtimeSubscription, onChange: (change: RealtimeChange) => void): () => void {
    channelSequence += 1;
    const channel = this.client.channel(`app:${spec.table}:${channelSequence}`).on(
      'postgres_changes',
      {
        event: spec.event ?? '*',
        schema: spec.schema ?? 'public',
        table: spec.table,
        ...(spec.filter === undefined ? {} : { filter: spec.filter }),
      },
      (payload) => {
        const change = toRealtimeChange(payload);
        if (change) onChange(change);
      },
    );
    channel.subscribe();
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}

/** Test and preview adapter: `emit` delivers a change to matching subscribers. */
export class InMemoryRealtimeSource implements RealtimeSource {
  private readonly listeners = new Set<{
    spec: RealtimeSubscription;
    onChange: (change: RealtimeChange) => void;
  }>();

  subscribe(spec: RealtimeSubscription, onChange: (change: RealtimeChange) => void): () => void {
    const entry = { spec, onChange };
    this.listeners.add(entry);
    return () => {
      this.listeners.delete(entry);
    };
  }

  emit(change: RealtimeChange): void {
    for (const { spec, onChange } of this.listeners) {
      const eventMatches =
        spec.event === undefined || spec.event === '*' || spec.event === change.event;
      if (spec.table === change.table && eventMatches) onChange(change);
    }
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }
}

/**
 * Subscribes while mounted and `enabled`. The callback may change every render; the subscription
 * is only rebuilt when the table, event or filter changes.
 */
export function useRealtimeSubscription(
  spec: RealtimeSubscription,
  onChange: (change: RealtimeChange) => void,
  enabled = true,
): void {
  const { realtime } = useContainer();
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  const { table, schema, event, filter } = spec;
  useEffect(() => {
    if (!enabled) return undefined;
    return realtime.subscribe(
      {
        table,
        ...(schema === undefined ? {} : { schema }),
        ...(event === undefined ? {} : { event }),
        ...(filter === undefined ? {} : { filter }),
      },
      (change) => {
        callback.current(change);
      },
    );
  }, [realtime, table, schema, event, filter, enabled]);
}

/** The common case: refetch a query whenever rows of a table change (order status, claims). */
export function useRealtimeInvalidation(
  spec: RealtimeSubscription,
  queryKey: QueryKey,
  enabled = true,
): void {
  const queryClient = useQueryClient();
  useRealtimeSubscription(
    spec,
    () => {
      void queryClient.invalidateQueries({ queryKey });
    },
    enabled,
  );
}
