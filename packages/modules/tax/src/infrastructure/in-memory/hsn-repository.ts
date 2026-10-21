import { ok, type AsyncResult } from '@pravah/kernel';
import { normalizeHsnCode, suggestHsn, type HsnEntry } from '../../domain/hsn';
import { hsnMasterEntries } from '../../domain/hsn-master-data';
import { type HsnRepository } from '../../domain/ports';

/** The seeded master in a map; tests and demos may add codes. */
export class InMemoryHsnRepository implements HsnRepository {
  private readonly entries = new Map<string, HsnEntry>();

  constructor(seed: readonly HsnEntry[] = hsnMasterEntries()) {
    for (const entry of seed) this.entries.set(entry.code, entry);
  }

  add(entry: HsnEntry): void {
    this.entries.set(entry.code, entry);
  }

  all(): readonly HsnEntry[] {
    return [...this.entries.values()];
  }

  findByCode(code: string): AsyncResult<HsnEntry | null> {
    const normalized = normalizeHsnCode(code);
    if (!normalized.ok) return Promise.resolve(normalized);
    return Promise.resolve(ok(this.entries.get(normalized.value) ?? null));
  }

  findByCodes(codes: readonly string[]): AsyncResult<readonly HsnEntry[]> {
    const wanted = new Set(codes.map((c) => c.replace(/\s+/g, '')));
    return Promise.resolve(ok(this.all().filter((e) => wanted.has(e.code))));
  }

  suggest(query: string, limit: number): AsyncResult<readonly HsnEntry[]> {
    return Promise.resolve(ok(suggestHsn(this.all(), query, limit)));
  }
}
