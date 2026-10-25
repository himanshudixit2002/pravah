import { CustomerMerged, type EventEnvelope, type EventPublisher } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type IdGenerator,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { type Contact } from '../../domain/contact';
import { Customer, type CustomerProps } from '../../domain/customer';
import {
  findDuplicateGroups,
  trigramSimilarity,
  type DuplicateGroup,
} from '../../domain/duplicates';
import { CustomerErrors } from '../../domain/errors';
import { applyImportUpdate } from '../../domain/import';
import { type MergePlan } from '../../domain/merge';
import {
  type CustomerListQuery,
  type CustomerRepository,
  type ImportRowResult,
  type ImportUpsertRow,
  type UnitOfWorkMeta,
} from '../../domain/ports';
import { customerCursorOf, isAfterCursor, parseCustomerCursor } from '../cursor';
import { holdsContact, isLiveCustomer, type InMemoryCustomersStore } from './store';

/** pg_trgm's default `similarity_threshold`; `customers_search` uses the `%` operator at the same value. */
export const SEARCH_SIMILARITY = 0.3;

export interface InMemoryCustomerRepositoryDeps {
  /** Receives `CustomerCreated` and `CustomerMerged`, as the SQL functions append them (ADR-0051). */
  readonly publisher: EventPublisher | null;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** Only a query that looks like a phone number (digits, +, spaces, dashes, brackets) searches phones. */
const PHONE_QUERY = /^[0-9+\s\-()]+$/;

/**
 * The search box matches names (substring or trigram), phone digits and email substrings, as
 * `customers_search` does.
 */
export function matchesSearch(customer: CustomerProps, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (q.length === 0) return true;
  const name = customer.displayName.toLowerCase();
  if (name.includes(q) || trigramSimilarity(name, q) >= SEARCH_SIMILARITY) return true;
  const digits = q.replace(/[^0-9+]/g, '');
  if (PHONE_QUERY.test(q) && /[0-9]/.test(digits) && customer.phone?.includes(digits)) return true;
  return customer.email?.includes(q) ?? false;
}

function newestFirst(a: CustomerProps, b: CustomerProps): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

export class InMemoryCustomerRepository implements CustomerRepository {
  constructor(
    private readonly store: InMemoryCustomersStore,
    private readonly deps: InMemoryCustomerRepositoryDeps,
  ) {}

  async insert(customer: Customer): AsyncResult<void> {
    const s = customer.snapshot();
    const duplicate = this.duplicateOf(s.organizationId, s.phone, s.email, null);
    if (duplicate !== null) {
      return err(CustomerErrors.Duplicate({ existingCustomerId: duplicate.id }));
    }
    this.store.customers.set(s.id, s);
    await this.publish(customer.pullEvents());
    return ok();
  }

  findById(organizationId: OrganizationId, id: CustomerId): AsyncResult<Customer | null> {
    const found = this.store.customer(organizationId, id);
    return Promise.resolve(ok(found === null ? null : Customer.rehydrate(found)));
  }

  findByIds(organizationId: OrganizationId, ids: readonly CustomerId[]): AsyncResult<Customer[]> {
    const out: Customer[] = [];
    for (const id of new Set(ids)) {
      const found = this.store.customer(organizationId, id);
      if (found !== null) out.push(Customer.rehydrate(found));
    }
    return Promise.resolve(ok(out));
  }

  findByContacts(
    organizationId: OrganizationId,
    contacts: readonly Contact[],
  ): AsyncResult<Customer[]> {
    const rows = this.store
      .customersOf(organizationId)
      .filter((c) => contacts.some((contact) => holdsContact(c, contact)))
      .sort((a, b) => -newestFirst(a, b));
    return Promise.resolve(ok(rows.map((c) => Customer.rehydrate(c))));
  }

  async save(customer: Customer): AsyncResult<Customer> {
    const s = customer.snapshot();
    const current = this.store.customer(s.organizationId, s.id);
    if (current === null) return err(CustomerErrors.NotFound({ customerId: s.id }));
    if (current.version !== s.version) {
      return err(
        CommonErrors.Conflict({
          customerId: s.id,
          expectedVersion: s.version,
          actualVersion: current.version,
        }),
      );
    }
    if (isLiveCustomer(s)) {
      const duplicate = this.duplicateOf(s.organizationId, s.phone, s.email, s.id);
      if (duplicate !== null) {
        return err(CustomerErrors.Duplicate({ existingCustomerId: duplicate.id }));
      }
    }
    const next: CustomerProps = { ...s, version: current.version + 1 };
    this.store.customers.set(s.id, next);
    await this.publish(customer.pullEvents());
    return ok(Customer.rehydrate(next));
  }

  list(query: CustomerListQuery): AsyncResult<Page<Customer>> {
    const cursor = parseCustomerCursor(query.page.cursor);
    if (!cursor.ok) return Promise.resolve(cursor);
    const wantedTags =
      query.tags === undefined ? null : query.tags.map((t) => t.trim().toLowerCase());
    const rows = this.store
      .customersOf(query.organizationId, query.includeInactive !== true)
      .filter((c) => query.search === undefined || matchesSearch(c, query.search))
      .filter((c) => wantedTags === null || wantedTags.some((t) => c.tags.includes(t)))
      .filter((c) => query.isB2b === undefined || c.isB2b === query.isB2b)
      .filter((c) => query.linked === undefined || (c.userId !== null) === query.linked)
      .filter((c) => cursor.value === null || isAfterCursor(c, cursor.value))
      .sort(newestFirst)
      .slice(0, query.page.limit + 1)
      .map((c) => Customer.rehydrate(c));
    return Promise.resolve(
      ok(pageFromRows(rows, query.page.limit, (c) => customerCursorOf(c.snapshot()))),
    );
  }

  findDuplicateGroups(
    organizationId: OrganizationId,
    limit: number,
  ): AsyncResult<DuplicateGroup[]> {
    return Promise.resolve(
      ok(findDuplicateGroups(this.store.customersOf(organizationId)).slice(0, limit)),
    );
  }

  async upsertImport(
    organizationId: OrganizationId,
    rows: readonly ImportUpsertRow[],
    meta: UnitOfWorkMeta,
  ): AsyncResult<ImportRowResult[]> {
    const now = this.deps.clock.now();
    const results: ImportRowResult[] = [];
    const events: EventEnvelope[] = [];
    for (const row of rows) {
      const incoming = row.profile;
      const matches = this.store
        .customersOf(organizationId)
        .filter(
          (c) =>
            (incoming.phone !== null && c.phone === incoming.phone) ||
            (incoming.email !== null && c.email === incoming.email),
        );
      if (matches.length > 1) {
        results.push({
          rowNumber: row.rowNumber,
          action: 'failed',
          customerId: null,
          error: 'CUSTOMER_DUPLICATE: phone and email belong to different customers',
        });
        continue;
      }
      const existing = matches[0];
      if (existing !== undefined) {
        const merged = applyImportUpdate(existing, incoming, row.explicitConsent);
        if (!merged.ok) {
          results.push({
            rowNumber: row.rowNumber,
            action: 'failed',
            customerId: null,
            error: merged.error.toString(),
          });
          continue;
        }
        this.store.customers.set(existing.id, {
          ...existing,
          ...merged.value,
          version: existing.version + 1,
          updatedAt: now,
        });
        results.push({
          rowNumber: row.rowNumber,
          action: 'updated',
          customerId: existing.id,
          error: null,
        });
        continue;
      }
      const created = Customer.create({
        ...incoming,
        id: this.deps.ids.next<'CustomerId'>(),
        organizationId,
        source: 'import',
        actorId: meta.actorId,
        now,
        eventId: this.deps.ids.next(),
        correlationId: meta.correlationId,
      });
      if (!created.ok) {
        results.push({
          rowNumber: row.rowNumber,
          action: 'failed',
          customerId: null,
          error: created.error.toString(),
        });
        continue;
      }
      this.store.customers.set(created.value.id, created.value.snapshot());
      events.push(...created.value.pullEvents());
      results.push({
        rowNumber: row.rowNumber,
        action: 'created',
        customerId: created.value.id,
        error: null,
      });
    }
    await this.publish(events);
    return ok(results);
  }

  async merge(plan: MergePlan, meta: UnitOfWorkMeta): AsyncResult<Customer> {
    const now = this.deps.clock.now();
    const invalid = (reason: string, details: Record<string, unknown> = {}) =>
      err(CustomerErrors.MergeInvalid({ reason, survivorId: plan.survivorId, ...details }));
    const survivor = this.store.customer(plan.organizationId, plan.survivorId);
    if (survivor === null) return err(CustomerErrors.NotFound({ customerId: plan.survivorId }));
    if (!isLiveCustomer(survivor)) return invalid('survivor is not active');
    const losers: CustomerProps[] = [];
    for (const id of new Set(plan.loserIds)) {
      if (id === survivor.id) return invalid('survivor cannot be a loser');
      const loser = this.store.customer(plan.organizationId, id);
      if (loser === null) return err(CustomerErrors.NotFound({ customerId: id }));
      if (!isLiveCustomer(loser)) return invalid('loser is not active', { loserId: id });
      if (loser.userId !== null && survivor.userId !== null && loser.userId !== survivor.userId) {
        return invalid('linked to different accounts', { loserId: id });
      }
      losers.push(loser);
    }
    // Same order of checks as `customers_merge`: state first, then the versions the plan was built on.
    for (const row of [survivor, ...losers]) {
      const expected = plan.expectedVersions[row.id];
      if (expected !== undefined && expected !== row.version) {
        return err(
          CommonErrors.Conflict({
            customerId: row.id,
            expectedVersion: expected,
            actualVersion: row.version,
          }),
        );
      }
    }
    let userId: UserId | null = survivor.userId;
    let linkedAt = survivor.linkedAt;
    for (const loser of losers) {
      if (userId === null && loser.userId !== null) {
        userId = loser.userId;
        linkedAt = loser.linkedAt;
      }
      this.store.customers.set(loser.id, {
        ...loser,
        status: 'merged',
        mergedIntoId: survivor.id,
        deletedAt: now,
        updatedAt: now,
        version: loser.version + 1,
      });
      for (const address of this.store.addressesOf(loser.id)) {
        this.store.addresses.set(address.id, {
          ...address,
          customerId: survivor.id,
          isDefault: false,
          updatedAt: now,
        });
      }
      for (const balance of this.store.balancesOf(loser.id)) {
        this.store.balances.set(balance.invoiceId, {
          ...balance,
          customerId: survivor.id,
          updatedAt: now,
        });
      }
      this.store.stats.delete(loser.id);
    }
    const next: CustomerProps = {
      ...survivor,
      ...plan.profile,
      userId,
      linkedAt,
      version: survivor.version + 1,
      updatedAt: now,
    };
    this.store.customers.set(survivor.id, next);
    if (this.store.balancesOf(survivor.id).length > 0 || this.store.stats.has(survivor.id)) {
      this.store.resumStats(plan.organizationId, survivor.id, now);
    }
    await this.publish([
      CustomerMerged.create(
        {
          organizationId: plan.organizationId,
          survivorCustomerId: survivor.id,
          mergedCustomerIds: losers.map((l) => l.id),
        },
        {
          id: this.deps.ids.next(),
          occurredAt: now,
          organizationId: plan.organizationId,
          actorId: meta.actorId,
          ...(meta.correlationId === undefined ? {} : { correlationId: meta.correlationId }),
        },
      ),
    ]);
    return ok(Customer.rehydrate(next));
  }

  findUserIds(customerIds: readonly CustomerId[]): AsyncResult<ReadonlyMap<CustomerId, UserId>> {
    const out = new Map<CustomerId, UserId>();
    for (const id of customerIds) {
      const c = this.store.customers.get(id);
      if (c !== undefined && c.userId !== null) out.set(id, c.userId);
    }
    return Promise.resolve(ok(out));
  }

  private duplicateOf(
    organizationId: OrganizationId,
    phone: string | null,
    email: string | null,
    excludeId: CustomerId | null,
  ): CustomerProps | null {
    for (const c of this.store.customersOf(organizationId)) {
      if (c.id === excludeId) continue;
      if (phone !== null && c.phone === phone) return c;
      if (email !== null && c.email === email) return c;
    }
    return null;
  }

  private async publish(events: readonly EventEnvelope[]): Promise<void> {
    if (this.deps.publisher !== null && events.length > 0)
      await this.deps.publisher.publish(events);
  }
}
