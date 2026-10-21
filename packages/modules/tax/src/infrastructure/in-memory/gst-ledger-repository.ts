import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DocumentRef, type GstLedgerEntry } from '../../domain/gst-ledger';
import { type GstLedgerRepository } from '../../domain/ports';
import { type TaxPeriod } from '../../domain/tax-period';

const keyOf = (ref: DocumentRef) => `${ref.documentType}:${ref.documentId}`;

/**
 * Mirrors the SQL function's semantics: one row per (document type, document id), replays replace the
 * amounts but keep the first id and never clear a reversal that already happened.
 */
export class InMemoryGstLedgerRepository implements GstLedgerRepository {
  private readonly rows = new Map<string, GstLedgerEntry>();

  all(): readonly GstLedgerEntry[] {
    return [...this.rows.values()];
  }

  upsert(entry: GstLedgerEntry): AsyncResult<GstLedgerEntry> {
    const key = keyOf(entry);
    const existing = this.rows.get(key);
    const saved: GstLedgerEntry = existing
      ? { ...entry, id: existing.id, reversedBy: existing.reversedBy ?? entry.reversedBy }
      : entry;
    this.rows.set(key, saved);
    return Promise.resolve(ok(saved));
  }

  reverse(
    organizationId: OrganizationId,
    ref: DocumentRef,
    reversedBy: string,
  ): AsyncResult<boolean> {
    const existing = this.rows.get(keyOf(ref));
    if (!existing) return Promise.resolve(ok(false));
    if (existing.organizationId !== organizationId || existing.reversedBy !== null) {
      return Promise.resolve(ok(false));
    }
    this.rows.set(keyOf(ref), { ...existing, reversedBy });
    return Promise.resolve(ok(true));
  }

  findByDocument(
    organizationId: OrganizationId,
    ref: DocumentRef,
  ): AsyncResult<GstLedgerEntry | null> {
    const existing = this.rows.get(keyOf(ref));
    return Promise.resolve(ok(existing?.organizationId === organizationId ? existing : null));
  }

  listByPeriod(
    organizationId: OrganizationId,
    period: TaxPeriod,
  ): AsyncResult<readonly GstLedgerEntry[]> {
    const out = this.all()
      .filter((e) => e.organizationId === organizationId && e.period.equals(period))
      .sort(
        (a, b) =>
          a.occurredAt.getTime() - b.occurredAt.getTime() ||
          a.documentNumber.localeCompare(b.documentNumber),
      );
    return Promise.resolve(ok(out));
  }
}
