import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DocumentRef, type GstLedgerEntry } from '../../domain/gst-ledger';
import { compareLedgerEntries } from '../../domain/ledger-order';
import { reversalPlaceholder, type LedgerReversal } from '../../domain/ledger-reversal';
import { type GstLedgerRepository } from '../../domain/ports';
import { type TaxPeriod } from '../../domain/tax-period';

const keyOf = (ref: DocumentRef) => `${ref.documentType}:${ref.documentId}`;

/**
 * Mirrors the SQL functions' semantics: one row per (document type, document id), replays replace the
 * amounts but keep the first id and never clear a reversal, a void before its document parks a
 * reversed placeholder, and a document id recorded for another organization is never overwritten.
 */
export class InMemoryGstLedgerRepository implements GstLedgerRepository {
  private readonly rows = new Map<string, GstLedgerEntry>();

  all(): readonly GstLedgerEntry[] {
    return [...this.rows.values()];
  }

  upsert(entry: GstLedgerEntry): AsyncResult<GstLedgerEntry> {
    const key = keyOf(entry);
    const existing = this.rows.get(key);
    if (existing && existing.organizationId !== entry.organizationId) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            reason: 'document is recorded for another organization',
            documentType: entry.documentType,
            documentId: entry.documentId,
          }),
        ),
      );
    }
    const saved: GstLedgerEntry = existing
      ? { ...entry, id: existing.id, reversedBy: existing.reversedBy ?? entry.reversedBy }
      : entry;
    this.rows.set(key, saved);
    return Promise.resolve(ok(saved));
  }

  reverse(
    organizationId: OrganizationId,
    ref: DocumentRef,
    reversal: LedgerReversal,
  ): AsyncResult<boolean> {
    const existing = this.rows.get(keyOf(ref));
    if (!existing) {
      this.rows.set(keyOf(ref), reversalPlaceholder(organizationId, ref, reversal));
      return Promise.resolve(ok(true));
    }
    if (existing.organizationId !== organizationId || existing.reversedBy !== null) {
      return Promise.resolve(ok(false));
    }
    this.rows.set(keyOf(ref), { ...existing, reversedBy: reversal.reversedBy });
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
      .sort(compareLedgerEntries);
    return Promise.resolve(ok(out));
  }
}
