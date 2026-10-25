import { type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  CryptoIdGenerator,
  Money,
  asId,
  err,
  ok,
  systemClock,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { toCustomerFactsDto } from '../../application/dto';
import { Customer } from '../../domain/customer';
import { duplicatePairs } from '../../domain/duplicates';
import { type OtpHasher, type ImportUpsertRow } from '../../domain/ports';
import { Segment } from '../../domain/segment';
import { validateSegmentConditions } from '../../domain/segment-dsl';
import { toLinkVerificationView } from '../../domain/link-verification';
import { CONTACT_TYPES, CUSTOMER_SOURCES } from '../../domain/types';
import { isAfterCursor } from '../cursor';
import { InMemoryAddressRepository } from '../in-memory/address-repository';
import { InMemoryCustomerRepository, matchesSearch } from '../in-memory/customer-repository';
import { InMemoryCustomerFactsReader } from '../in-memory/facts-reader';
import { InMemoryLinkVerificationRepository } from '../in-memory/link-verification-repository';
import { InMemorySegmentRepository } from '../in-memory/segment-repository';
import { InMemoryCustomerStatsRepository } from '../in-memory/stats-repository';
import { InMemoryCustomersStore, isLiveCustomer } from '../in-memory/store';
import {
  FUNCTIONS,
  TABLES,
  type SupabaseFilter,
  type SupabaseLike,
  type SupabaseResponse,
  type SupabaseTable,
} from './client';
import {
  AddressRowSchema,
  CustomerRowSchema,
  ProfileJsonSchema,
  SegmentRowSchema,
  addressToRow,
  customerToRow,
  segmentToRow,
  statsToRow,
  toAddressProps,
  toCustomerProps,
  toSegmentProps,
  verificationViewToRow,
} from './rows';

type Row = Record<string, unknown>;
type Predicate = (row: Row) => boolean;
type Operation = 'select' | 'insert' | 'update';
/** Who is calling: the session set with `authenticateAs`, or the service-role view (`serviceClient`). */
type CallerRole = 'session' | 'service';

/** Functions granted to `service_role` only; any other caller gets `FORBIDDEN` (42501), as in SQL. */
const SERVER_ONLY: ReadonlySet<string> = new Set([
  FUNCTIONS.recordSalesFact,
  FUNCTIONS.startLink,
  FUNCTIONS.linkByQr,
]);

const UuidArg = z.uuid();
const ImportRowJsonSchema = z.object({
  rowNumber: z.number().int().positive(),
  profile: ProfileJsonSchema,
  explicitConsent: z.object({
    marketing: z.boolean().optional(),
    whatsapp: z.boolean().optional(),
  }),
});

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

/**
 * How a failure reaches supabase-js: a unique partial index violated by a table write is `23505`; a SQL
 * function raises `CODE: detail` (duplicates carry the existing id, as `customers_create` does).
 */
function toPgError(
  error: DomainError,
  via: 'table' | 'function',
): NonNullable<SupabaseResponse['error']> {
  if (
    via === 'table' &&
    (error.code === 'CUSTOMER_DUPLICATE' || error.code === 'SEGMENT_DUPLICATE')
  ) {
    return {
      message: 'duplicate key value violates unique constraint',
      code: '23505',
      details: error.code,
    };
  }
  const detail =
    error.code === 'CUSTOMER_DUPLICATE' && typeof error.details.existingCustomerId === 'string'
      ? error.details.existingCustomerId
      : error.message;
  const code =
    error.code === 'UNAUTHENTICATED' ? '28000' : error.code === 'FORBIDDEN' ? '42501' : 'P0001';
  return { message: `${error.code}: ${detail}`, code };
}

class FakeQuery implements SupabaseFilter {
  private readonly predicates: Predicate[] = [];
  private readonly orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private returning = false;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
    private readonly operation: Operation,
    private readonly payload: unknown = null,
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
    if (result.error) return result;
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

  private async execute(): Promise<SupabaseResponse> {
    switch (this.operation) {
      case 'select': {
        let out = this.db.rowsOf(this.table).filter((r) => this.matches(r));
        for (const order of [...this.orders].reverse()) {
          out = [...out].sort(
            (a, b) => compare(a[order.column], b[order.column]) * (order.ascending ? 1 : -1),
          );
        }
        if (this.limitCount !== null) out = out.slice(0, this.limitCount);
        return { data: out, error: null };
      }
      case 'insert': {
        const rows = Array.isArray(this.payload) ? (this.payload as Row[]) : [this.payload as Row];
        const inserted: Row[] = [];
        for (const row of rows) {
          const result = await this.db.insertRow(this.table, row);
          if (!result.ok) return { data: null, error: toPgError(result.error, 'table') };
          inserted.push(result.value);
        }
        return { data: this.returning ? inserted : null, error: null };
      }
      case 'update': {
        const touched: Row[] = [];
        for (const row of this.db.rowsOf(this.table).filter((r) => this.matches(r))) {
          const result = await this.db.updateRow(this.table, { ...row, ...(this.payload as Row) });
          if (!result.ok) return { data: null, error: toPgError(result.error, 'table') };
          touched.push(result.value);
        }
        return { data: this.returning ? touched : null, error: null };
      }
    }
  }
}

export interface FakeSupabaseOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly publisher?: EventPublisher | null;
  readonly hasher: OtpHasher;
  readonly startsPerHour?: number;
}

/**
 * Stand-in for supabase-js over this module's tables and SQL functions, backed by the in-memory store and
 * adapters: `from()` reads and writes snake_case rows of the store, `rpc()` runs each `customers_*`
 * function's behaviour and renders the JSON the real function returns. The Supabase adapters therefore
 * exercise their real argument mapping and row parsing without Postgres. Not a general PostgREST emulator.
 */
export class FakeSupabase implements SupabaseLike {
  readonly store = new InMemoryCustomersStore();
  readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly adapters: {
    customers: InMemoryCustomerRepository;
    addresses: InMemoryAddressRepository;
    segments: InMemorySegmentRepository;
    stats: InMemoryCustomerStatsRepository;
    facts: InMemoryCustomerFactsReader;
    links: InMemoryLinkVerificationRepository;
  };
  private currentUser: UserId | null = null;

  constructor(options: FakeSupabaseOptions) {
    this.clock = options.clock ?? systemClock;
    this.ids = options.ids ?? new CryptoIdGenerator();
    const publisher = options.publisher ?? null;
    const shared = { publisher, ids: this.ids, clock: this.clock };
    this.adapters = {
      customers: new InMemoryCustomerRepository(this.store, shared),
      addresses: new InMemoryAddressRepository(this.store),
      segments: new InMemorySegmentRepository(this.store, this.clock),
      stats: new InMemoryCustomerStatsRepository(this.store, this.clock),
      facts: new InMemoryCustomerFactsReader(this.store, this.clock),
      links: new InMemoryLinkVerificationRepository(this.store, {
        ...shared,
        hasher: options.hasher,
        startsPerHour: options.startsPerHour,
      }),
    };
  }

  /** Simulates `auth.uid()` for the user-scoped SQL functions. */
  authenticateAs(userId: string | null): void {
    this.currentUser = userId === null ? null : asId<'UserId'>(userId);
  }

  from(table: string): SupabaseTable {
    return {
      select: () => new FakeQuery(this, table, 'select'),
      insert: (rows) => new FakeQuery(this, table, 'insert', rows),
      update: (values) => new FakeQuery(this, table, 'update', values),
    };
  }

  rpc(fn: string, args: Record<string, unknown> = {}): Promise<SupabaseResponse> {
    return this.rpcAs('session', fn, args);
  }

  /**
   * The service-role client over the same store: the only caller the server-only functions
   * (`customers_start_link`, `customers_link_by_qr`, `customers_record_sales_fact`) accept.
   */
  serviceClient(): SupabaseLike {
    return {
      from: (table) => this.from(table),
      rpc: (fn, args = {}) => this.rpcAs('service', fn, args),
    };
  }

  private async rpcAs(
    role: CallerRole,
    fn: string,
    args: Record<string, unknown>,
  ): Promise<SupabaseResponse> {
    try {
      if (SERVER_ONLY.has(fn) && role !== 'service') {
        return {
          data: null,
          error: toPgError(CommonErrors.Forbidden({ reason: 'server only' }), 'function'),
        };
      }
      const result = await this.call(fn, args, role);
      return result.ok
        ? { data: result.value, error: null }
        : { data: null, error: toPgError(result.error, 'function') };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      return { data: null, error: { message, code: 'P0001' } };
    }
  }

  rowsOf(table: string): Row[] {
    switch (table) {
      case TABLES.customers:
        return [...this.store.customers.values()].map((c) => ({ ...customerToRow(c) }));
      case TABLES.addresses:
        return [...this.store.addresses.values()].map((a) => ({ ...addressToRow(a) }));
      case TABLES.segments:
        return [...this.store.segments.values()].map((s) => ({ ...segmentToRow(s) }));
      case TABLES.stats:
        return [...this.store.stats.values()].map((s) => {
          const row = statsToRow(s);
          return {
            ...row,
            lifetime_spend_minor: Number(row.lifetime_spend_minor),
            outstanding_minor: Number(row.outstanding_minor),
          };
        });
      case TABLES.verifications:
        // Only the columns `authenticated` may select: the hash and the full contact never leave.
        return [...this.store.verifications.values()].map((v) => ({
          ...verificationViewToRow(toLinkVerificationView(v)),
        }));
      case TABLES.verifiedContacts:
        return this.store.verifiedContacts.map((v) => ({
          user_id: v.userId,
          contact_type: v.contact.type,
          contact_value: v.contact.value,
          verified_at: v.verifiedAt.toISOString(),
        }));
      default:
        throw new Error(`FakeSupabase: unknown table ${table}`);
    }
  }

  async insertRow(table: string, row: Row): Promise<Result<Row>> {
    const now = this.clock.now().toISOString();
    switch (table) {
      case TABLES.addresses: {
        const parsed = AddressRowSchema.parse({
          created_at: now,
          updated_at: now,
          created_by: this.currentUser,
          ...row,
        });
        const inserted = await this.adapters.addresses.insert(toAddressProps(parsed));
        return inserted.ok ? ok({ ...addressToRow(inserted.value) }) : inserted;
      }
      case TABLES.segments: {
        const parsed = SegmentRowSchema.parse({
          version: 1,
          created_at: now,
          updated_at: now,
          created_by: this.currentUser,
          deleted_at: null,
          ...row,
        });
        const props = toSegmentProps(parsed);
        if (!props.ok) return props;
        const inserted = await this.adapters.segments.insert(Segment.rehydrate(props.value));
        return inserted.ok ? ok({ ...segmentToRow(props.value) }) : inserted;
      }
      default:
        throw new Error(`FakeSupabase: inserts into ${table} go through a SQL function`);
    }
  }

  async updateRow(table: string, row: Row): Promise<Result<Row>> {
    const now = this.clock.now().toISOString();
    switch (table) {
      case TABLES.customers: {
        const props = toCustomerProps(CustomerRowSchema.parse({ ...row, updated_at: now }));
        const saved = await this.adapters.customers.save(Customer.rehydrate(props));
        return saved.ok ? ok({ ...customerToRow(saved.value.snapshot()) }) : saved;
      }
      case TABLES.segments: {
        const props = toSegmentProps(SegmentRowSchema.parse({ ...row, updated_at: now }));
        if (!props.ok) return props;
        const saved = await this.adapters.segments.save(Segment.rehydrate(props.value));
        return saved.ok ? ok({ ...segmentToRow(saved.value.snapshot()) }) : saved;
      }
      default:
        throw new Error(`FakeSupabase: updates of ${table} go through a SQL function`);
    }
  }

  /** `auth.uid()`: the session's user; the service role has none. */
  private requireUser(role: CallerRole): Result<UserId> {
    return role === 'service' || this.currentUser === null
      ? err(CommonErrors.Unauthenticated())
      : ok(this.currentUser);
  }

  private meta(correlation: unknown): { actorId: UserId | null; correlationId?: string } {
    return { actorId: this.currentUser, ...this.correlation(correlation) };
  }

  private correlation(value: unknown): { correlationId?: string } {
    return typeof value === 'string' ? { correlationId: value } : {};
  }

  /** `customers_start_link`: the safe view plus `matched`; a no-match start is stored, exhausted. */
  private async startLink(a: Record<string, unknown>): Promise<Result<unknown>> {
    const id = asId<'LinkVerificationId'>(UuidArg.parse(a.p_id));
    const started = await this.adapters.links.start({
      id,
      userId: asId<'UserId'>(UuidArg.parse(a.p_user_id)),
      contact: {
        type: z.enum(CONTACT_TYPES).parse(a.p_contact_type),
        value: z.string().parse(a.p_contact_value),
      },
      contactMasked: z.string().parse(a.p_contact_masked),
      otpHash: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .parse(a.p_otp_hash),
      expiresAt: new Date(z.string().parse(a.p_expires_at)),
      attempts: 0,
      maxAttempts: z.number().int().parse(a.p_max_attempts),
      verifiedAt: null,
      createdAt: this.clock.now(),
    });
    if (started.ok) return ok({ ...verificationViewToRow(started.value), matched: true });
    const stored = this.store.verifications.get(id);
    if (started.error.code !== 'LINK_NO_MATCH' || stored === undefined) return started;
    return ok({ ...verificationViewToRow(toLinkVerificationView(stored)), matched: false });
  }

  private async call(
    fn: string,
    a: Record<string, unknown>,
    role: CallerRole,
  ): Promise<Result<unknown>> {
    switch (fn) {
      case FUNCTIONS.create: {
        const profile = ProfileJsonSchema.parse(a.p_profile);
        const created = Customer.create({
          ...profile,
          id: asId<'CustomerId'>(UuidArg.parse(a.p_id)),
          organizationId: asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
          source: z.enum(CUSTOMER_SOURCES).parse(a.p_source),
          actorId: this.currentUser,
          now: this.clock.now(),
          eventId: this.ids.next(),
          correlationId: typeof a.p_correlation_id === 'string' ? a.p_correlation_id : undefined,
        });
        if (!created.ok) return created;
        const inserted = await this.adapters.customers.insert(created.value);
        return inserted.ok ? ok(customerToRow(created.value.snapshot())) : inserted;
      }
      case FUNCTIONS.search:
        return ok(this.search(a));
      case FUNCTIONS.findDuplicates: {
        const org = asId<'OrganizationId'>(UuidArg.parse(a.p_org));
        return ok(
          duplicatePairs(this.store.customersOf(org)).map((p) => ({
            customer_id_a: p.a,
            customer_id_b: p.b,
            score: p.score,
          })),
        );
      }
      case FUNCTIONS.upsertImport: {
        const rows: ImportUpsertRow[] = z.array(ImportRowJsonSchema).parse(a.p_rows);
        return this.adapters.customers.upsertImport(
          asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
          rows,
          this.meta(a.p_correlation_id),
        );
      }
      case FUNCTIONS.merge: {
        const merged = await this.adapters.customers.merge(
          {
            organizationId: asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
            survivorId: asId<'CustomerId'>(UuidArg.parse(a.p_survivor)),
            loserIds: z
              .array(UuidArg)
              .parse(a.p_losers)
              .map((id) => asId<'CustomerId'>(id)),
            profile: ProfileJsonSchema.parse(a.p_profile),
            expectedVersions: z
              .record(z.string(), z.number().int())
              .parse(a.p_expected_versions ?? {}),
          },
          this.meta(a.p_correlation_id),
        );
        return merged.ok ? ok(customerToRow(merged.value.snapshot())) : merged;
      }
      case FUNCTIONS.userIds: {
        const ids = z
          .array(UuidArg)
          .parse(a.p_customer_ids)
          .map((id) => asId<'CustomerId'>(id));
        const found = await this.adapters.customers.findUserIds(ids);
        return found.ok
          ? ok(
              [...found.value.entries()].map(([customer_id, user_id]) => ({
                customer_id,
                user_id,
              })),
            )
          : found;
      }
      case FUNCTIONS.segmentPreview: {
        const conditions = validateSegmentConditions(a.p_conditions);
        if (!conditions.ok) return conditions;
        const preview = await this.adapters.segments.preview(
          asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
          conditions.value,
          z.number().int().parse(a.p_sample),
        );
        return preview.ok
          ? ok({
              count: preview.value.count,
              sample: preview.value.sample.map((c) => customerToRow(c.snapshot())),
            })
          : preview;
      }
      case FUNCTIONS.inSegment: {
        const members = await this.adapters.segments.membersOf(
          asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
          asId<'SegmentId'>(UuidArg.parse(a.p_segment_id)),
        );
        return members.ok ? ok(members.value.map((customer_id) => ({ customer_id }))) : members;
      }
      case FUNCTIONS.facts: {
        const facts = await this.adapters.facts.read(
          asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
          asId<'CustomerId'>(UuidArg.parse(a.p_customer)),
        );
        return facts.ok ? ok(facts.value === null ? null : toCustomerFactsDto(facts.value)) : facts;
      }
      case FUNCTIONS.recordSalesFact:
        return this.recordSalesFact(a);
      case FUNCTIONS.startLink:
        return this.startLink(a);
      case FUNCTIONS.confirmLink: {
        const user = this.requireUser(role);
        if (!user.ok) return user;
        return this.adapters.links.confirm(
          asId<'LinkVerificationId'>(UuidArg.parse(a.p_verification_id)),
          user.value,
          z.string().parse(a.p_otp),
          this.meta(a.p_correlation_id),
        );
      }
      case FUNCTIONS.linkByQr: {
        const userId = asId<'UserId'>(UuidArg.parse(a.p_user_id));
        const outcome = await this.adapters.links.linkByQr(
          userId,
          asId<'CustomerId'>(UuidArg.parse(a.p_customer_id)),
          'invoice_qr',
          { actorId: userId, ...this.correlation(a.p_correlation_id) },
        );
        if (!outcome.ok) return outcome;
        return ok({
          outcome: outcome.value.outcome,
          organizationId: outcome.value.ref.organizationId,
          customerId: outcome.value.ref.customerId,
          contact: outcome.value.outcome === 'verification_required' ? outcome.value.contact : null,
        });
      }
      case FUNCTIONS.myLinkedBusinesses: {
        const user = this.requireUser(role);
        if (!user.ok) return user;
        const businesses = await this.adapters.links.listLinkedBusinesses(user.value);
        return businesses.ok
          ? ok(
              businesses.value.map((b) => ({
                organization_id: b.organizationId,
                organization_slug: b.organizationSlug,
                organization_name: b.organizationName,
                customer_id: b.customerId,
                linked_at: b.linkedAt.toISOString(),
              })),
            )
          : businesses;
      }
      default:
        throw new Error(`FakeSupabase: unknown function ${fn}`);
    }
  }

  private search(a: Record<string, unknown>): Row[] {
    const org = asId<'OrganizationId'>(UuidArg.parse(a.p_org));
    const search = typeof a.p_search === 'string' ? a.p_search : null;
    const tags = Array.isArray(a.p_tags) ? (a.p_tags as string[]) : null;
    const isB2b = typeof a.p_is_b2b === 'boolean' ? a.p_is_b2b : null;
    const linked = typeof a.p_linked === 'boolean' ? a.p_linked : null;
    const includeInactive = a.p_include_inactive === true;
    const cursor =
      typeof a.p_after_created_at === 'string' && typeof a.p_after_id === 'string'
        ? { c: a.p_after_created_at, id: a.p_after_id }
        : null;
    const limit = z.number().int().parse(a.p_limit);
    return this.store
      .customersOf(org, false)
      .filter((c) => includeInactive || isLiveCustomer(c))
      .filter((c) => search === null || matchesSearch(c, search))
      .filter((c) => tags === null || tags.some((t) => c.tags.includes(t)))
      .filter((c) => isB2b === null || c.isB2b === isB2b)
      .filter((c) => linked === null || (c.userId !== null) === linked)
      .filter((c) => cursor === null || isAfterCursor(c, cursor))
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || (x.id < y.id ? 1 : -1))
      .slice(0, limit)
      .map((c) => ({ ...customerToRow(c) }));
  }

  private async recordSalesFact(a: Record<string, unknown>): Promise<Result<unknown>> {
    const ref = {
      organizationId: asId<'OrganizationId'>(UuidArg.parse(a.p_org)),
      customerId: asId<'CustomerId'>(UuidArg.parse(a.p_customer)),
      invoiceId: asId<'InvoiceId'>(UuidArg.parse(a.p_invoice)),
    };
    const money = () =>
      Money.of(z.string().parse(a.p_amount_minor), z.string().parse(a.p_currency));
    const kind = z.enum(['issued', 'payment', 'paid', 'voided', 'credit_note']).parse(a.p_kind);
    const stats = await (() => {
      switch (kind) {
        case 'issued':
          return this.adapters.stats.recordInvoiceIssued({
            ...ref,
            grandTotal: money(),
            issuedAt: new Date(z.string().parse(a.p_at)),
          });
        case 'payment':
          return this.adapters.stats.recordInvoicePayment({ ...ref, remaining: money() });
        case 'paid':
          return this.adapters.stats.recordInvoicePaid(ref);
        case 'voided':
          return this.adapters.stats.recordInvoiceVoided(ref);
        case 'credit_note':
          return this.adapters.stats.recordCreditNote({
            ...ref,
            creditNoteId: z.string().parse(a.p_ref),
            total: money(),
          });
      }
    })();
    if (!stats.ok) return stats;
    const row = statsToRow(stats.value);
    return ok({
      ...row,
      lifetime_spend_minor: row.lifetime_spend_minor.toString(),
      outstanding_minor: row.outstanding_minor.toString(),
    });
  }
}
