import {
  asId,
  encodeCursor,
  unwrapOrThrow,
  type FixedClock,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type ContractSuite, WELL_KNOWN } from '@pravah/testing';
import { expect, it } from 'vitest';
import { StoredFile } from '../../domain/file';
import { type FileRepository } from '../../domain/ports';
import { buildStoragePath } from '../../domain/storage-path';
import { type FileId, type FilePurpose } from '../../domain/types';
import { validateUpload } from '../../domain/upload-policy';

/** What each `FileRepository` adapter under test provides. */
export interface FileRepositoryFixture {
  readonly repository: FileRepository;
  /** Events the unit of work published, by name. */
  publishedEventNames(): readonly string[];
  /**
   * Stores that stamp `created_at` themselves (Postgres `default now()`) expose the clock they stamp
   * with, so tests can create rows at chosen instants. Stores that keep the domain's `createdAt` (in
   * memory) leave it out.
   */
  readonly storeClock?: FixedClock;
}

/** Inserts `file` so that the store records the file's own `createdAt`, whoever stamps it. */
async function insertAt(fixture: FileRepositoryFixture, file: StoredFile): Promise<void> {
  fixture.storeClock?.set(file.snapshot().createdAt);
  unwrapOrThrow(await fixture.repository.insert(file));
}

let counter = 0;
function fileId(): FileId {
  counter += 1;
  return asId<'FileId'>(`10000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`);
}

/** Options of `pendingFile`. */
export interface PendingOptions {
  readonly purpose?: FilePurpose;
  readonly organizationId?: OrganizationId | null;
  readonly ownerUserId?: UserId | null;
  readonly sizeBytes?: number;
  readonly now?: Date;
  readonly owner?: { ownerType: string; ownerId: string };
  readonly fileName?: string;
}

/**
 * A pending organization file (or a user file when `ownerUserId` is given), with the path
 * `RequestUpload` would build for it. Throws when the options cannot make a valid file.
 */
export function pendingFile(options: PendingOptions = {}): StoredFile {
  const purpose = options.purpose ?? 'product_image';
  const spec = unwrapOrThrow(
    validateUpload({
      purpose,
      contentType: purpose === 'invoice_pdf' ? 'application/pdf' : 'image/png',
      sizeBytes: options.sizeBytes ?? 100,
    }),
  );
  const id = fileId();
  const organizationId =
    options.organizationId === undefined ? WELL_KNOWN.organizationA : options.organizationId;
  const ownerUserId = options.ownerUserId ?? null;
  const tail = { purpose, fileId: id, extension: spec.extension };
  let path: string;
  if (spec.ownership === 'user') {
    if (ownerUserId === null) throw new Error(`${purpose} files need ownerUserId`);
    path = buildStoragePath({ ownership: 'user', ownerUserId, ...tail });
  } else {
    if (organizationId === null) throw new Error(`${purpose} files need organizationId`);
    path = buildStoragePath({ ownership: 'organization', organizationId, ...tail });
  }
  return unwrapOrThrow(
    StoredFile.create({
      id,
      spec,
      path,
      organizationId,
      ownerUserId,
      declaredSizeBytes: options.sizeBytes ?? 100,
      fileName: options.fileName,
      owner: options.owner,
      actorId: WELL_KNOWN.ownerA,
      now: options.now ?? new Date('2026-04-01T09:00:00.000Z'),
    }),
  );
}

const meta = (n: number) => ({
  eventId: `20000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`,
  occurredAt: new Date('2026-04-01T10:00:00.000Z'),
  actorId: WELL_KNOWN.ownerA,
  correlationId: 'corr',
});

/** What every `FileRepository` adapter must satisfy (run with `describeContract`). */
export const fileRepositoryContract: ContractSuite<FileRepositoryFixture> = (factory) => {
  it('inserts a pending file and finds it by id', async () => {
    const { repository } = await factory();
    const file = pendingFile({ fileName: 'Chai menu.png' });
    expect((await repository.insert(file)).ok).toBe(true);
    const found = await repository.findById(file.id);
    expect(found.ok).toBe(true);
    if (!found.ok || found.value === null) throw new Error('expected the file');
    expect(found.value.snapshot()).toMatchObject({
      id: file.id,
      status: 'pending',
      purpose: 'product_image',
      ownerType: 'organization',
      ownerId: WELL_KNOWN.organizationA,
      fileName: 'Chai menu.png',
      createdBy: WELL_KNOWN.ownerA,
      updatedBy: WELL_KNOWN.ownerA,
      version: 1,
    });
    const unnamed = pendingFile();
    await repository.insert(unnamed);
    const plain = await repository.findById(unnamed.id);
    expect(plain.ok && plain.value?.snapshot().fileName).toBeNull();
    const unknown = await repository.findById(fileId());
    expect(unknown.ok && unknown.value === null).toBe(true);
  });

  it('refuses a duplicate id or path', async () => {
    const { repository } = await factory();
    const file = pendingFile();
    expect((await repository.insert(file)).ok).toBe(true);
    const again = await repository.insert(file);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('CONFLICT');
    const samePath = StoredFile.rehydrate({
      ...pendingFile().snapshot(),
      path: file.snapshot().path,
    });
    const collision = await repository.insert(samePath);
    expect(!collision.ok && collision.error.code).toBe('CONFLICT');
  });

  it('finalizes pending -> ready, records sizes and publishes FileUploaded exactly once', async () => {
    const fixture = await factory();
    const file = pendingFile();
    await fixture.repository.insert(file);
    unwrapOrThrow(
      file.finalize({ sizeBytes: 4321, width: 10, height: 20, checksum: 'abc' }, meta(1)),
    );
    const saved = await fixture.repository.finalize(file);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.snapshot()).toMatchObject({
      status: 'ready',
      sizeBytes: 4321,
      width: 10,
      height: 20,
      checksum: 'abc',
      version: 2,
    });
    expect(fixture.publishedEventNames()).toEqual(['FileUploaded']);
    expect(file.pullEvents()).toEqual([]);
    const again = await fixture.repository.finalize(saved.value);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('INVALID_STATE_TRANSITION');
    const missing = await fixture.repository.finalize(pendingFile());
    expect(missing.ok).toBe(false);
  });

  it('saves with optimistic concurrency', async () => {
    const { repository } = await factory();
    const file = pendingFile();
    await repository.insert(file);
    unwrapOrThrow(
      file.attachTo({ ownerType: 'product', ownerId: 'p-1' }, new Date(), WELL_KNOWN.ownerB),
    );
    const first = await repository.save(file);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // The last writer is recorded, not left as the original uploader.
    expect(first.value.snapshot()).toMatchObject({
      ownerType: 'product',
      ownerId: 'p-1',
      createdBy: WELL_KNOWN.ownerA,
      updatedBy: WELL_KNOWN.ownerB,
      version: 2,
    });
    // `file` still carries version 1: a stale write must be refused.
    unwrapOrThrow(file.attachTo({ ownerType: 'product', ownerId: 'p-2' }, new Date()));
    const stale = await repository.save(file);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('CONFLICT');
    const fresh = first.value;
    unwrapOrThrow(fresh.markDeleted(new Date('2026-04-02T00:00:00.000Z'), WELL_KNOWN.ownerA));
    const deleted = await repository.save(fresh);
    expect(deleted.ok).toBe(true);
    if (deleted.ok)
      expect(deleted.value.snapshot()).toMatchObject({
        status: 'deleted',
        updatedBy: WELL_KNOWN.ownerA,
        version: 3,
      });
    const ghost = await repository.save(pendingFile());
    expect(ghost.ok).toBe(false);
  });

  it('save never confirms an upload nor revives a deleted file', async () => {
    const fixture = await factory();
    const { repository } = fixture;
    const file = pendingFile();
    unwrapOrThrow(await repository.insert(file));
    unwrapOrThrow(file.finalize({ sizeBytes: 10 }, meta(30)));
    const confirmed = await repository.save(file);
    expect(!confirmed.ok && confirmed.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(fixture.publishedEventNames()).toEqual([]);
    const stored = unwrapOrThrow(await repository.findById(file.id));
    if (stored === null) throw new Error('expected the file');
    expect(stored.snapshot()).toMatchObject({ status: 'pending', version: 1 });
    unwrapOrThrow(stored.markDeleted(new Date('2026-04-02T00:00:00.000Z')));
    const deleted = unwrapOrThrow(await repository.save(stored));
    const revived = StoredFile.rehydrate({
      ...deleted.snapshot(),
      status: 'pending',
      deletedAt: null,
    });
    const refused = await repository.save(revived);
    expect(!refused.ok && refused.error.code).toBe('INVALID_STATE_TRANSITION');
    const after = unwrapOrThrow(await repository.findById(file.id));
    expect(after?.status).toBe('deleted');
  });

  it('lists files for an owner newest first with keyset pagination and hides deleted ones', async () => {
    const fixture = await factory();
    const { repository } = fixture;
    const owner = { ownerType: 'product', ownerId: 'prod-1' };
    const times = [
      '2026-04-01T09:00:00.000Z',
      '2026-04-01T09:00:01.000Z',
      '2026-04-01T09:00:01.000Z',
      '2026-04-01T09:00:02.000Z',
    ];
    const files = times.map((now) => pendingFile({ owner, now: new Date(now) }));
    for (const f of files) await insertAt(fixture, f);
    await repository.insert(pendingFile({ owner: { ownerType: 'product', ownerId: 'other' } }));
    await repository.insert(pendingFile({ owner, organizationId: WELL_KNOWN.organizationB }));
    const deletedFile = pendingFile({ owner, now: new Date('2026-04-01T09:00:03.000Z') });
    await insertAt(fixture, deletedFile);
    unwrapOrThrow(deletedFile.markDeleted(new Date()));
    await repository.save(deletedFile);

    const base = { organizationId: WELL_KNOWN.organizationA, ...owner };
    const page1 = await repository.listForOwner({ ...base, page: { limit: 2 } });
    expect(page1.ok).toBe(true);
    if (!page1.ok) return;
    expect(page1.value.items).toHaveLength(2);
    expect(page1.value.nextCursor).not.toBeNull();
    const page2 = await repository.listForOwner({
      ...base,
      page: { limit: 2, cursor: page1.value.nextCursor ?? '' },
    });
    expect(page2.ok).toBe(true);
    if (!page2.ok) return;
    expect(page2.value.items).toHaveLength(2);
    expect(page2.value.nextCursor).toBeNull();
    const seen = [...page1.value.items, ...page2.value.items].map((f) => f.id);
    expect(new Set(seen).size).toBe(4);
    expect(seen).toEqual(expect.arrayContaining(files.map((f) => f.id)));
    const created = [...page1.value.items, ...page2.value.items].map((f) =>
      f.snapshot().createdAt.getTime(),
    );
    expect(created).toEqual(times.map((t) => new Date(t).getTime()).sort((a, b) => b - a));

    const withDeleted = await repository.listForOwner({
      ...base,
      includeDeleted: true,
      page: { limit: 10 },
    });
    expect(withDeleted.ok && withDeleted.value.items.length).toBe(5);
    const byPurpose = await repository.listForOwner({
      ...base,
      purpose: 'logo',
      page: { limit: 10 },
    });
    expect(byPurpose.ok && byPurpose.value.items.length).toBe(0);
    const badCursor = await repository.listForOwner({ ...base, page: { limit: 2, cursor: '!!!' } });
    expect(badCursor.ok).toBe(false);
    // Well-formed cursors whose fields are not a timestamp and a uuid are refused, not spliced.
    for (const forged of [
      { createdAt: '2026-04-01T09:00:00Z,status.eq.deleted', id: files[0]?.id },
      { createdAt: '2026-04-01T09:00:00Z', id: 'x),or(id.neq.0' },
      { createdAt: '2026-04-01T09:00:00Z', id: files[0]?.id, extra: true },
      { createdAt: 'yesterday', id: files[0]?.id },
    ]) {
      const result = await repository.listForOwner({
        ...base,
        page: { limit: 2, cursor: encodeCursor(forged) },
      });
      expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED');
    }
  });

  it('sums quota over organization-owned pending and ready files only', async () => {
    const { repository } = await factory();
    const pending = pendingFile({ sizeBytes: 100 });
    const ready = pendingFile({ sizeBytes: 250 });
    const deleted = pendingFile({ sizeBytes: 1000 });
    const userOwned = pendingFile({
      purpose: 'avatar',
      organizationId: null,
      ownerUserId: WELL_KNOWN.ownerA,
      sizeBytes: 5000,
    });
    const otherOrg = pendingFile({ organizationId: WELL_KNOWN.organizationB, sizeBytes: 7000 });
    for (const f of [pending, ready, deleted, userOwned, otherOrg]) {
      expect((await repository.insert(f)).ok).toBe(true);
    }
    unwrapOrThrow(ready.finalize({ sizeBytes: 300 }, meta(2)));
    expect((await repository.finalize(ready)).ok).toBe(true);
    unwrapOrThrow(deleted.markDeleted(new Date()));
    expect((await repository.save(deleted)).ok).toBe(true);
    const used = await repository.quotaUsed(WELL_KNOWN.organizationA);
    expect(used.ok && used.value).toBe(400);
    const other = await repository.quotaUsed(WELL_KNOWN.organizationB);
    expect(other.ok && other.value).toBe(7000);
  });

  it('exposes only the public fields of public, ready, live files', async () => {
    const { repository } = await factory();
    const logo = pendingFile({ purpose: 'logo' });
    const invoice = pendingFile({ purpose: 'invoice_pdf' });
    const dropped = pendingFile({ purpose: 'logo' });
    for (const f of [logo, invoice, dropped]) expect((await repository.insert(f)).ok).toBe(true);
    const pending = await repository.findPublicRef(logo.id);
    expect(pending.ok && pending.value).toBeNull();
    for (const [i, f] of [logo, invoice, dropped].entries()) {
      unwrapOrThrow(f.finalize({ sizeBytes: 50, width: 40, height: 30 }, meta(10 + i)));
      expect((await repository.finalize(f)).ok).toBe(true);
    }
    const ready = await repository.findPublicRef(logo.id);
    expect(ready.ok && ready.value).toEqual({
      id: logo.id,
      ref: logo.ref,
      contentType: 'image/png',
      width: 40,
      height: 30,
    });
    const privateFile = await repository.findPublicRef(invoice.id);
    expect(privateFile.ok && privateFile.value).toBeNull();
    const current = unwrapOrThrow(await repository.findById(dropped.id));
    if (current === null) throw new Error('expected the file');
    unwrapOrThrow(current.markDeleted(new Date('2026-04-02T00:00:00.000Z')));
    expect((await repository.save(current)).ok).toBe(true);
    const deleted = await repository.findPublicRef(dropped.id);
    expect(deleted.ok && deleted.value).toBeNull();
    const unknown = await repository.findPublicRef(fileId());
    expect(unknown.ok && unknown.value).toBeNull();
  });

  it('lists stale upload intents oldest first, pending ones only', async () => {
    const fixture = await factory();
    const { repository } = fixture;
    const oldest = pendingFile({ now: new Date('2026-03-01T00:00:00.000Z') });
    const older = pendingFile({ now: new Date('2026-03-02T00:00:00.000Z') });
    const fresh = pendingFile({ now: new Date('2026-04-01T00:00:00.000Z') });
    const finished = pendingFile({ now: new Date('2026-02-01T00:00:00.000Z') });
    const withdrawn = pendingFile({ now: new Date('2026-02-01T00:00:00.000Z') });
    for (const f of [fresh, older, oldest, finished, withdrawn]) await insertAt(fixture, f);
    unwrapOrThrow(finished.finalize({ sizeBytes: 10 }, meta(20)));
    expect((await repository.finalize(finished)).ok).toBe(true);
    unwrapOrThrow(withdrawn.markDeleted(new Date('2026-02-01T00:00:01.000Z')));
    expect((await repository.save(withdrawn)).ok).toBe(true);
    const stale = await repository.listPendingBefore(new Date('2026-03-02T00:00:00.000Z'), 10);
    expect(stale.ok && stale.value.map((f) => f.id)).toEqual([oldest.id, older.id]);
    const first = await repository.listPendingBefore(new Date('2026-05-01T00:00:00.000Z'), 1);
    expect(first.ok && first.value.map((f) => f.id)).toEqual([oldest.id]);
    const none = await repository.listPendingBefore(new Date('2026-01-01T00:00:00.000Z'), 10);
    expect(none.ok && none.value).toEqual([]);
  });

  it('lists purgeable files oldest first and removes rows', async () => {
    const { repository } = await factory();
    const old = pendingFile();
    const recent = pendingFile();
    const alive = pendingFile();
    for (const f of [old, recent, alive]) await repository.insert(f);
    unwrapOrThrow(old.markDeleted(new Date('2026-03-01T00:00:00.000Z')));
    unwrapOrThrow(recent.markDeleted(new Date('2026-04-01T00:00:00.000Z')));
    await repository.save(old);
    await repository.save(recent);
    const purgeable = await repository.listDeletedBefore(new Date('2026-03-15T00:00:00.000Z'), 10);
    expect(purgeable.ok).toBe(true);
    if (!purgeable.ok) return;
    expect(purgeable.value.map((f) => f.id)).toEqual([old.id]);
    const all = await repository.listDeletedBefore(new Date('2026-05-01T00:00:00.000Z'), 1);
    expect(all.ok && all.value.map((f) => f.id)).toEqual([old.id]);
    const removed = await repository.remove([old.id, recent.id, fileId()]);
    expect(removed.ok && removed.value).toBe(2);
    expect((await repository.findById(old.id)).ok).toBe(true);
    const gone = await repository.findById(old.id);
    expect(gone.ok && gone.value).toBeNull();
    const none = await repository.remove([]);
    expect(none.ok && none.value).toBe(0);
  });
};
