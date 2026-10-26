import { err, ok, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import {
  isBlocklistEntryActive,
  matchBlocklist,
  type BlocklistCandidate,
  type BlocklistEntry,
  type BlocklistFilter,
  type BlocklistMatch,
  type NewBlocklistEntry,
} from '../../domain/blocklist';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  type AdminWriteMeta,
  type BlocklistLookup,
  type BlocklistRepository,
} from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';
import { keysetPage } from './keyset';

/** Anti-fraud lookups against the in-memory blocklist (rewards' and engagement's tests use this). */
export class InMemoryBlocklistLookup implements BlocklistLookup {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  match(candidates: readonly BlocklistCandidate[]): AsyncResult<readonly BlocklistMatch[]> {
    return Promise.resolve(
      ok(matchBlocklist([...this.db.blocklist.values()], candidates, this.db.now)),
    );
  }
}

/** Blocklist administration with `admin_add_to_blocklist` / `admin_remove_from_blocklist` rules. */
export class InMemoryBlocklistRepository implements BlocklistRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  list(filter: BlocklistFilter, page: PageRequest): AsyncResult<Page<BlocklistEntry>> {
    const now = this.db.now;
    const query = filter.query?.trim().toLowerCase();
    const rows = [...this.db.blocklist.values()].filter(
      (e) =>
        (filter.kind === undefined || e.kind === filter.kind) &&
        (query === undefined || query.length === 0 || e.value.toLowerCase().includes(query)) &&
        (filter.includeExpired === true || isBlocklistEntryActive(e, now)),
    );
    return Promise.resolve(keysetPage(rows, (e) => ({ at: e.createdAt, id: e.id }), 'desc', page));
  }

  findById(id: string): AsyncResult<BlocklistEntry | null> {
    return Promise.resolve(ok(this.db.blocklist.get(id) ?? null));
  }

  async add(entry: NewBlocklistEntry, meta: AdminWriteMeta): AsyncResult<BlocklistEntry> {
    const duplicate = [...this.db.blocklist.values()].some(
      (e) => e.kind === entry.kind && e.value === entry.value,
    );
    if (duplicate) return err(PlatformAdminErrors.BlocklistEntryExists({ kind: entry.kind }));
    const stored: BlocklistEntry = {
      id: this.db.deps.ids.next(),
      kind: entry.kind,
      value: entry.value,
      reason: entry.reason,
      addedBy: meta.adminUserId,
      expiresAt: entry.expiresAt,
      // manual entries; entries tied to a risk signal come from RiskSignalRepository.resolve
      riskSignalId: null,
      createdAt: meta.at,
    };
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.blocklistEntryAdded,
      targetType: 'blocklist_entry',
      targetId: stored.id,
      organizationId: null,
      before: null,
      after: stored,
    });
    if (!recorded.ok) return recorded;
    this.db.blocklist.set(stored.id, stored);
    return ok(stored);
  }

  async remove(id: string, reason: string, meta: AdminWriteMeta): AsyncResult<BlocklistEntry> {
    const current = this.db.blocklist.get(id);
    if (current === undefined)
      return err(PlatformAdminErrors.BlocklistEntryNotFound({ entryId: id }));
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.blocklistEntryRemoved,
      targetType: 'blocklist_entry',
      targetId: id,
      organizationId: null,
      before: current,
      after: { removed: true, reason },
    });
    if (!recorded.ok) return recorded;
    this.db.blocklist.delete(id);
    return ok(current);
  }
}
