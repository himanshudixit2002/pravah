import {
  type MarketplaceClientLike,
  type MarketplaceFilterBuilder,
  type MarketplaceQueryBuilder,
  type OrderOptions,
  type UpsertOptions,
} from './client';

export interface ScriptedResponse {
  readonly data: unknown;
  readonly error: { message: string; code?: string } | null;
}

export interface RecordedCall {
  readonly target: string;
  readonly steps: [string, ...unknown[]][];
}

const OK_EMPTY: ScriptedResponse = { data: null, error: null };

class ScriptedChain implements MarketplaceFilterBuilder {
  constructor(
    private readonly call: RecordedCall,
    private readonly respond: () => ScriptedResponse,
  ) {}

  private step(name: string, ...args: unknown[]): this {
    this.call.steps.push([name, ...args]);
    return this;
  }

  select(columns?: string) {
    return this.step('select', columns);
  }
  eq(column: string, value: unknown) {
    return this.step('eq', column, value);
  }
  in(column: string, values: readonly unknown[]) {
    return this.step('in', column, values);
  }
  is(column: string, value: boolean | null) {
    return this.step('is', column, value);
  }
  lte(column: string, value: unknown) {
    return this.step('lte', column, value);
  }
  or(filters: string) {
    return this.step('or', filters);
  }
  order(column: string, options?: OrderOptions) {
    return this.step('order', column, options);
  }
  limit(count: number) {
    return this.step('limit', count);
  }
  maybeSingle(): PromiseLike<unknown> {
    this.call.steps.push(['maybeSingle']);
    return Promise.resolve(this.respond());
  }
  then<T1 = unknown, T2 = never>(
    onfulfilled?: ((value: unknown) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.respond()).then(onfulfilled, onrejected);
  }
}

/**
 * A stand-in for supabase-js that records every chain step and RPC call and answers from a script,
 * so the adapters' query building, argument mapping and row parsing are tested without a database.
 */
export class ScriptedClient implements MarketplaceClientLike {
  readonly calls: RecordedCall[] = [];
  private readonly tables = new Map<string, ScriptedResponse>();
  private readonly functions = new Map<string, ScriptedResponse>();

  onTable(table: string, response: ScriptedResponse): this {
    this.tables.set(table, response);
    return this;
  }

  onRpc(fn: string, response: ScriptedResponse): this {
    this.functions.set(fn, response);
    return this;
  }

  from(table: string): MarketplaceQueryBuilder {
    const call: RecordedCall = { target: table, steps: [] };
    this.calls.push(call);
    const chain = new ScriptedChain(call, () => this.tables.get(table) ?? OK_EMPTY);
    return {
      select: (columns?: string) => chain.select(columns),
      insert: (values: Record<string, unknown>) => {
        call.steps.push(['insert', values]);
        return chain;
      },
      update: (values: Record<string, unknown>) => {
        call.steps.push(['update', values]);
        return chain;
      },
      upsert: (values: Record<string, unknown>, options?: UpsertOptions) => {
        call.steps.push(['upsert', values, options]);
        return chain;
      },
      delete: () => {
        call.steps.push(['delete']);
        return chain;
      },
    };
  }

  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<unknown> {
    this.calls.push({ target: `rpc:${fn}`, steps: [['args', args]] });
    return Promise.resolve(this.functions.get(fn) ?? OK_EMPTY);
  }

  last(target: string): RecordedCall | undefined {
    return [...this.calls].reverse().find((c) => c.target === target);
  }

  argsOf(fn: string): Record<string, unknown> | undefined {
    const step = this.last(`rpc:${fn}`)?.steps[0];
    return step?.[1] as Record<string, unknown> | undefined;
  }
}

export function directoryRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    organization_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    slug: 'chai-point',
    display_name: 'Chai Point',
    tagline: null,
    categories: ['cafe'],
    primary_category: 'cafe',
    city: 'Pune',
    state_code: '27',
    latitude: 18.52,
    longitude: 73.85,
    locations: [],
    contact: {
      phone: '+919876543210',
      whatsapp: null,
      email: null,
      website: null,
      showCall: true,
      showWhatsapp: true,
      showDirections: true,
    },
    social: { instagram: 'https://instagram.com/chaipoint', tiktok: 'https://t.example' },
    is_verified: true,
    rating_avg: 4.5,
    rating_count: 2,
    has_live_offers: false,
    is_featured: false,
    priority_rank: 0,
    custom_theme_allowed: false,
    follower_count: 3,
    joined_at: '2026-01-15T00:00:00.123456+00:00',
    logo_file_id: null,
    cover_file_id: null,
    brand_color: null,
    theme_preset: 'calm',
    ordering_mode: 'enquiry',
    hours: { mon: [{ open: '09:00', close: '21:00' }], holiday_note: [] },
    holidays: [],
    timezone: 'Asia/Kolkata',
    is_listed: true,
    refreshed_at: '2026-10-26T04:30:00+00:00',
    ...overrides,
  };
}
