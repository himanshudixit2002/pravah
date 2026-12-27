import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Page,
  type Result,
} from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';
import { type InvoiceId } from '../../domain/ids';
import { LoyaltyAccount } from '../../domain/loyalty/account';
import {
  BASE_EARN_SOURCES,
  LEDGER_SOURCES,
  type PointsLedgerEntry,
} from '../../domain/loyalty/ledger';
import { BASE_MULTIPLIER_BP, pointsValue, type VoidPolicy } from '../../domain/loyalty/program';
import {
  type EarnCommand,
  type LedgerQuery,
  type LedgerWrite,
  type LoyaltyAccountRepository,
  type RedeemCommand,
  type RevokeRewardCommand,
} from '../../domain/ports';
import { newestFirstPage } from '../cursor';
import { InMemoryEngagementStore } from './store';

const accountKey = (organizationId: string, customerId: string) =>
  InMemoryEngagementStore.key(organizationId, customerId);

/** In-memory mirror of the points SQL functions: lock, lots FIFO, immutable rows, tier, events. */
export class InMemoryLoyaltyAccountRepository implements LoyaltyAccountRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  private load(organizationId: OrganizationId, customerId: CustomerId): LoyaltyAccount {
    const row = this.store.accounts.get(accountKey(organizationId, customerId));
    return row
      ? LoyaltyAccount.rehydrate(row)
      : LoyaltyAccount.open(organizationId, customerId, this.store.clock.now());
  }

  private persist(account: LoyaltyAccount, entries: readonly PointsLedgerEntry[]): void {
    const s = account.snapshot();
    this.store.accounts.set(accountKey(s.organizationId, s.customerId), {
      ...s,
      lots: account.liveLots(),
      version: s.version + 1,
    });
    this.store.ledger.push(...entries);
  }

  private tiers(organizationId: OrganizationId) {
    return this.store.programs.get(organizationId)?.tiers ?? [];
  }

  private reversed(lotId: string): boolean {
    return this.store.ledger.some((e) => e.kind === 'reverse' && e.lotId === lotId);
  }

  find(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<LoyaltyAccount | null> {
    const row = this.store.accounts.get(
      accountKey(organizationId, this.store.resolveCustomer(organizationId, customerId)),
    );
    return Promise.resolve(ok(row ? LoyaltyAccount.rehydrate(row) : null));
  }

  async earn(command: EarnCommand): AsyncResult<LedgerWrite> {
    const customerId = this.store.resolveCustomer(command.organizationId, command.customerId);
    const duplicate = this.store.ledger.find(
      (e) =>
        e.organizationId === command.organizationId &&
        e.kind === 'earn' &&
        e.sourceType === command.sourceType &&
        command.sourceId !== null &&
        e.sourceId === command.sourceId,
    );
    if (duplicate) return ok({ entries: [duplicate], account: null, replayed: true });
    if (command.sourceType === LEDGER_SOURCES.invoice && command.sourceInvoiceId !== null) {
      const current = await this.invoiceMultiplier(command.organizationId, command.sourceInvoiceId);
      if (current.ok && (current.value ?? null) !== (command.expectedMultiplierBp ?? null)) {
        return err(
          CommonErrors.Conflict({ record: 'loyalty_multiplier', reason: 'multiplier changed' }),
        );
      }
    }
    const account = this.load(command.organizationId, customerId);
    const entry = account.credit({
      entryId: command.entryId,
      kind: 'earn',
      points: command.points,
      sourceType: command.sourceType,
      sourceId: command.sourceId,
      sourceInvoiceId: command.sourceInvoiceId,
      campaignId: command.campaignId,
      expiresAt: command.expiresAt,
      details: command.details,
      now: command.now,
    });
    if (!entry.ok) return entry;
    account.applyTier(this.tiers(command.organizationId), 'points', command.now);
    this.persist(account, [entry.value]);
    return ok({ entries: [entry.value], account, replayed: false });
  }

  redeem(command: RedeemCommand): AsyncResult<LedgerWrite> {
    const key =
      command.idempotencyKey === null
        ? null
        : InMemoryEngagementStore.key(command.organizationId, command.idempotencyKey);
    const replay = key === null ? undefined : this.store.redemptions.get(key);
    if (replay) return Promise.resolve(ok({ ...replay, account: null, replayed: true }));
    const program = this.store.programs.get(command.organizationId);
    if (!program) return Promise.resolve(err(EngagementErrors.LoyaltyNotConfigured()));
    if (!program.isActive) return Promise.resolve(err(EngagementErrors.LoyaltyInactive()));
    const account = this.load(
      command.organizationId,
      this.store.resolveCustomer(command.organizationId, command.customerId),
    );
    const entry = account.redeem({
      entryId: command.entryId,
      points: command.points,
      minRedeemPoints: program.minRedeemPoints,
      value: pointsValue(program, command.points),
      invoiceId: command.invoiceId,
      reference: command.reference,
      now: command.now,
    });
    if (!entry.ok) return Promise.resolve(entry);
    this.persist(account, [entry.value]);
    const write: LedgerWrite = { entries: [entry.value], account, replayed: false };
    if (key !== null) this.store.redemptions.set(key, write);
    return Promise.resolve(ok(write));
  }

  reverseRewardCredit(command: RevokeRewardCommand): AsyncResult<LedgerWrite> {
    const customerId = this.store.resolveCustomer(command.organizationId, command.customerId);
    const credit = this.store.ledger.find(
      (e) =>
        e.organizationId === command.organizationId &&
        e.customerId === customerId &&
        e.kind === 'earn' &&
        e.sourceType === LEDGER_SOURCES.reward &&
        e.campaignId === command.campaignId &&
        e.sourceInvoiceId === command.sourceInvoiceId &&
        (command.points === null || e.delta === command.points) &&
        !this.reversed(e.id),
    );
    if (!credit) return Promise.resolve(ok({ entries: [], account: null, replayed: true }));
    return Promise.resolve(
      this.reverseCredit(credit, command.policy, command.now, command.campaignId),
    );
  }

  private reverseCredit(
    credit: PointsLedgerEntry,
    policy: VoidPolicy,
    now: Date,
    campaignId: RevokeRewardCommand['campaignId'] | null,
  ): Result<LedgerWrite, DomainError> {
    const account = this.load(credit.organizationId, credit.customerId);
    const entry = account.reverse({
      entryId: this.store.ids.next<'LedgerEntryId'>(),
      points: credit.delta,
      lotId: credit.id,
      policy,
      sourceInvoiceId: credit.sourceInvoiceId,
      campaignId,
      now,
    });
    if (!entry.ok) return entry;
    const entries = entry.value ? [entry.value] : [];
    this.persist(account, entries);
    return ok({ entries, account, replayed: entries.length === 0 });
  }

  reverseInvoice(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
    policy: VoidPolicy,
    now: Date,
  ): AsyncResult<LedgerWrite[]> {
    const credits = this.store.ledger.filter(
      (e) =>
        e.organizationId === organizationId &&
        e.kind === 'earn' &&
        e.sourceInvoiceId === invoiceId &&
        BASE_EARN_SOURCES.includes(e.sourceType) &&
        !this.reversed(e.id),
    );
    const writes: LedgerWrite[] = [];
    for (const credit of credits) {
      const written = this.reverseCredit(credit, policy, now, null);
      if (!written.ok) return Promise.resolve(written);
      writes.push(written.value);
    }
    return Promise.resolve(ok(writes));
  }

  expireDue(now: Date, limit: number): AsyncResult<LedgerWrite[]> {
    const writes: LedgerWrite[] = [];
    for (const row of this.store.accounts.values()) {
      if (writes.length >= limit) break;
      const account = LoyaltyAccount.rehydrate(row);
      const entries = account.expire(now, () => this.store.ids.next<'LedgerEntryId'>());
      if (entries.length === 0) continue;
      this.persist(account, entries);
      writes.push({ entries, account, replayed: false });
    }
    return Promise.resolve(ok(writes));
  }

  upgradeTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    tierKey: string,
    now: Date,
  ): AsyncResult<LedgerWrite> {
    const program = this.store.programs.get(organizationId);
    if (!program) return Promise.resolve(err(EngagementErrors.LoyaltyNotConfigured()));
    const account = this.load(
      organizationId,
      this.store.resolveCustomer(organizationId, customerId),
    );
    const upgraded = account.upgradeTier(tierKey, program.tiers, now);
    if (!upgraded.ok) return Promise.resolve(upgraded);
    this.persist(account, []);
    return Promise.resolve(ok({ entries: [], account, replayed: false }));
  }

  evaluateTier(
    organizationId: OrganizationId,
    customerId: CustomerId,
    now: Date,
  ): AsyncResult<LedgerWrite> {
    const program = this.store.programs.get(organizationId);
    if (!program) return Promise.resolve(err(EngagementErrors.LoyaltyNotConfigured()));
    const account = this.load(
      organizationId,
      this.store.resolveCustomer(organizationId, customerId),
    );
    account.applyTier(program.tiers, 'manual', now);
    this.persist(account, []);
    return Promise.resolve(ok({ entries: [], account, replayed: false }));
  }

  invoiceEarnEntry(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PointsLedgerEntry | null> {
    const entry = this.store.ledger.find(
      (e) =>
        e.organizationId === organizationId &&
        e.kind === 'earn' &&
        e.sourceType === LEDGER_SOURCES.invoice &&
        e.sourceId === invoiceId,
    );
    return Promise.resolve(ok(entry ?? null));
  }

  addMultiplier(
    organizationId: OrganizationId,
    _customerId: CustomerId,
    invoiceId: InvoiceId,
    multiplierBp: number,
    grantRef: string,
  ): AsyncResult<{ readonly maxBp: number; readonly inserted: boolean }> {
    const inserted = !this.store.multipliers.some((m) => m.grantRef === grantRef);
    if (inserted)
      this.store.multipliers.push({ organizationId, invoiceId, multiplierBp, grantRef });
    const maxBp = Math.max(
      ...this.store.multipliers
        .filter((m) => m.organizationId === organizationId && m.invoiceId === invoiceId)
        .map((m) => m.multiplierBp),
    );
    return Promise.resolve(ok({ maxBp, inserted }));
  }

  invoiceMultiplier(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<number | null> {
    const all = this.store.multipliers.filter(
      (m) => m.organizationId === organizationId && m.invoiceId === invoiceId,
    );
    return Promise.resolve(
      ok(all.length === 0 ? null : Math.max(...all.map((m) => m.multiplierBp))),
    );
  }

  appliedMultiplier(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<number> {
    const applied = this.store.ledger
      .filter(
        (e) =>
          e.organizationId === organizationId &&
          e.kind === 'earn' &&
          e.sourceInvoiceId === invoiceId,
      )
      .map((e) =>
        e.sourceType === LEDGER_SOURCES.invoice
          ? e.details.invoiceMultiplierBp
          : e.sourceType === LEDGER_SOURCES.invoiceMultiplier
            ? e.details.multiplierBp
            : null,
      )
      .filter((bp): bp is number => typeof bp === 'number');
    return Promise.resolve(ok(Math.max(BASE_MULTIPLIER_BP, ...applied)));
  }

  ledger(query: LedgerQuery): AsyncResult<Page<PointsLedgerEntry>> {
    const customerId = this.store.resolveCustomer(query.organizationId, query.customerId);
    const indexed = this.store.ledger
      .map((e, seq) => ({ e, seq }))
      .filter(({ e }) => e.organizationId === query.organizationId && e.customerId === customerId);
    // Same instant for several rows is common (one unit of work); the sequence orders them.
    const page = newestFirstPage(indexed, query.page.limit, query.page.cursor, ({ e, seq }) => ({
      at: e.at,
      id: `${seq.toString().padStart(12, '0')}`,
    }));
    if (!page.ok) return Promise.resolve(page);
    return Promise.resolve(
      ok({ items: page.value.items.map(({ e }) => e), nextCursor: page.value.nextCursor }),
    );
  }
}
