import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DrawEntryProps } from '../../domain/draw/entry';
import { type Draw } from '../../domain/draw/draw';
import { EngagementErrors } from '../../domain/errors';
import { type DrawId, type InvoiceId } from '../../domain/ids';
import {
  type DrawEntryRepository,
  type NewFreeEntry,
  type NewGrantEntry,
} from '../../domain/ports';
import { type InMemoryEngagementStore, type StoredEntry } from './store';

function plain(e: StoredEntry): DrawEntryProps {
  const { participantKey: _key, ...entry } = e;
  return entry;
}

export class InMemoryDrawEntryRepository implements DrawEntryRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  /** A named draw takes the entry only while it accepts entries; otherwise the campaign pool does. */
  private acceptingDraw(entry: NewGrantEntry): DrawId | null {
    if (entry.requestedDrawId === null) return null;
    const draw = this.store.draws.get(entry.requestedDrawId);
    const open =
      draw?.organizationId === entry.organizationId &&
      draw.campaignId === entry.campaignId &&
      (draw.status === 'draft' || draw.status === 'scheduled') &&
      entry.now.getTime() < draw.entriesCloseAt.getTime();
    return open ? entry.requestedDrawId : null;
  }

  addFromGrant(entry: NewGrantEntry): AsyncResult<DrawEntryProps> {
    const existing = [...this.store.entries.values()].find(
      (e) => e.source === 'reward' && e.sourceRef === entry.sourceRef,
    );
    if (existing) return Promise.resolve(ok(plain(existing)));
    const row: StoredEntry = {
      id: entry.id,
      organizationId: entry.organizationId,
      campaignId: entry.campaignId,
      drawId: this.acceptingDraw(entry),
      customerId: this.store.resolveCustomer(entry.organizationId, entry.customerId),
      source: 'reward',
      sourceRef: entry.sourceRef,
      sourceInvoiceId: entry.sourceInvoiceId,
      weight: entry.weight,
      status: 'eligible',
      ineligibleReason: null,
      createdAt: entry.now,
      participantKey: null,
    };
    this.store.entries.set(row.id, row);
    return Promise.resolve(ok(plain(row)));
  }

  addFreeEntry(entry: NewFreeEntry): AsyncResult<DrawEntryProps> {
    const draw = this.store.draws.get(entry.drawId);
    if (draw?.organizationId !== entry.organizationId || draw.status !== 'scheduled') {
      return Promise.resolve(err(EngagementErrors.DrawEntriesClosed({ drawId: entry.drawId })));
    }
    if (!draw.compliance.freeEntryEnabled)
      return Promise.resolve(err(EngagementErrors.FreeEntryDisabled()));
    if (entry.now.getTime() >= draw.entriesCloseAt.getTime()) {
      return Promise.resolve(err(EngagementErrors.DrawEntriesClosed({ drawId: entry.drawId })));
    }
    if (
      this.store.freeEntries.some(
        (f) => f.drawId === entry.drawId && f.customerId === entry.customerId,
      )
    ) {
      return Promise.resolve(err(EngagementErrors.FreeEntryDuplicate()));
    }
    const row: StoredEntry = {
      id: entry.id,
      organizationId: entry.organizationId,
      campaignId: entry.campaignId,
      drawId: entry.drawId,
      customerId: entry.customerId,
      source: 'free_entry',
      sourceRef: entry.id,
      sourceInvoiceId: null,
      weight: 1,
      status: 'eligible',
      ineligibleReason: null,
      createdAt: entry.now,
      participantKey: null,
    };
    this.store.entries.set(row.id, row);
    this.store.freeEntries.push({
      drawId: entry.drawId,
      customerId: entry.customerId,
      entryId: row.id,
      userId: entry.userId,
      regionCode: entry.declaration.regionCode ?? null,
      at: entry.now,
    });
    return Promise.resolve(ok(plain(row)));
  }

  commitCandidates(draw: Draw, asOf: Date): AsyncResult<DrawEntryProps[]> {
    const rows = [...this.store.entries.values()]
      .filter(
        (e) =>
          e.organizationId === draw.organizationId &&
          e.status === 'eligible' &&
          e.createdAt.getTime() <= asOf.getTime() &&
          (e.drawId === draw.id || (e.drawId === null && e.campaignId === draw.campaignId)),
      )
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return Promise.resolve(ok(rows.map(plain)));
  }

  markInvoiceVoided(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<number> {
    let count = 0;
    for (const e of this.store.entries.values()) {
      if (
        e.organizationId !== organizationId ||
        e.sourceInvoiceId !== invoiceId ||
        e.status !== 'eligible'
      )
        continue;
      const status = e.drawId === null ? null : this.store.draws.get(e.drawId)?.status;
      if (status === 'running' || status === 'completed') continue;
      this.store.entries.set(e.id, {
        ...e,
        status: 'ineligible',
        ineligibleReason: 'invoice_voided',
      });
      count += 1;
    }
    return Promise.resolve(ok(count));
  }

  invoiceIdsForDraw(organizationId: OrganizationId, drawId: DrawId): AsyncResult<InvoiceId[]> {
    const ids = new Set<InvoiceId>();
    for (const e of this.store.entries.values()) {
      if (
        e.organizationId === organizationId &&
        e.drawId === drawId &&
        e.status === 'eligible' &&
        e.sourceInvoiceId
      ) {
        ids.add(e.sourceInvoiceId);
      }
    }
    return Promise.resolve(ok([...ids]));
  }
}
