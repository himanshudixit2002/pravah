import { CommonErrors, err, ok, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { PurgeDeletedFilesUseCase } from './purge-deleted-files';
import { FileErrors } from '../domain/errors';
import {
  createFilesTestBed,
  withRepositoryOverrides,
  withStorageOverrides,
} from '../infrastructure/testing/test-bed';

const HOUR = 3_600_000;

describe('PurgeDeletedFilesUseCase', () => {
  it('removes bytes and rows of files deleted before the grace period', async () => {
    const bed = createFilesTestBed({ config: { purgeGraceSeconds: 3600 } });
    const old = await bed.uploadReady(bed.ownerA);
    const recent = await bed.uploadReady(bed.ownerA);
    const alive = await bed.uploadReady(bed.ownerA);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: old.id }, bed.ownerA));
    bed.harness.clock.advance(3_000_000);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: recent.id }, bed.ownerA));
    bed.harness.clock.advance(1_000_000);
    const result = await bed.files.purgeDeletedFiles.execute({}, bed.service);
    expect(result).toEqual({ ok: true, value: { purged: 1, expiredIntents: 0, failed: [] } });
    expect(bed.files.storage.has({ bucket: old.bucket, path: old.path })).toBe(false);
    expect(bed.files.storage.has({ bucket: recent.bucket, path: recent.path })).toBe(true);
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([recent.id, alive.id]);
    const everything = await bed.files.purgeDeletedFiles.execute(
      { graceSeconds: 0, limit: 10 },
      bed.service,
    );
    expect(everything.ok && everything.value.purged).toBe(1);
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([alive.id]);
    const nothing = await bed.files.purgeDeletedFiles.execute({ graceSeconds: 0 }, bed.service);
    expect(nothing.ok && nothing.value).toEqual({ purged: 0, expiredIntents: 0, failed: [] });
    expect(bed.harness.logger.records.some((r) => r.message === 'files.purge_rows_kept')).toBe(
      false,
    );
  });

  it('sweeps abandoned upload intents and their bytes after the pending TTL', async () => {
    const bed = createFilesTestBed({ config: { pendingIntentTtlSeconds: 24 * 3600 } });
    // Declared 10 bytes, PUT 9 MB, never finalized: the bytes sit in storage, 10 bytes are reserved.
    const abandoned = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'product_image', contentType: 'image/png', sizeBytes: 10 },
        bed.ownerA,
      ),
    );
    unwrapOrThrow(bed.files.storage.upload(abandoned.token, { sizeBytes: 9 * 1024 * 1024 }));
    const neverUploaded = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'avatar', contentType: 'image/png', sizeBytes: 10 },
        bed.customer,
      ),
    );
    bed.harness.clock.advance(23 * HOUR);
    const young = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 10 },
        bed.ownerA,
      ),
    );
    const finished = await bed.uploadReady(bed.ownerA);
    const tooEarly = unwrapOrThrow(await bed.files.purgeDeletedFiles.execute({}, bed.service));
    expect(tooEarly.expiredIntents).toBe(0);

    bed.harness.clock.advance(2 * HOUR);
    const swept = unwrapOrThrow(await bed.files.purgeDeletedFiles.execute({}, bed.service));
    expect(swept).toEqual({ purged: 0, expiredIntents: 2, failed: [] });
    expect(bed.files.storage.has({ bucket: abandoned.bucket, path: abandoned.path })).toBe(false);
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([young.fileId, finished.id]);
    expect(neverUploaded.fileId).not.toBe(young.fileId);
    const usage = unwrapOrThrow(await bed.files.getStorageUsage.execute({}, bed.ownerA));
    expect(usage.usedBytes).toBe(10 + finished.sizeBytes);
    const runs = bed.harness.logger.records.filter((r) => r.message === 'files.purged');
    expect(runs.at(-1)?.fields).toEqual({ purged: 0, expiredIntents: 2, failed: 0 });
  });

  it('keeps rows whose bytes could not be removed and reports them', async () => {
    const bed = createFilesTestBed();
    const stuck = await bed.uploadReady(bed.ownerA);
    const fine = await bed.uploadReady(bed.ownerA);
    for (const id of [stuck.id, fine.id])
      unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: id }, bed.ownerA));
    const flaky = withStorageOverrides(bed.files.storage, {
      delete: (ref) =>
        Promise.resolve(
          ref.path === stuck.path ? err(FileErrors.StorageFailure({ path: ref.path })) : ok(),
        ),
    });
    const useCase = new PurgeDeletedFilesUseCase({ ...bed.files.deps, storage: flaky });
    const result = await useCase.execute({ graceSeconds: 0 }, bed.service);
    expect(result.ok && result.value).toEqual({ purged: 1, expiredIntents: 0, failed: [stuck.id] });
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([stuck.id]);
    expect(bed.harness.logger.records.some((r) => r.message === 'files.purge_failed')).toBe(true);
  });

  it('warns when bytes went but the store kept rows', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA));
    // What an RLS-scoped client gets: the delete matches no row it may delete.
    const rlsScoped = new PurgeDeletedFilesUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        remove: () => Promise.resolve(ok(0)),
      }),
    });
    const result = unwrapOrThrow(await rlsScoped.execute({ graceSeconds: 0 }, bed.service));
    expect(result.purged).toBe(0);
    const warning = bed.harness.logger.records.find((r) => r.message === 'files.purge_rows_kept');
    expect(warning?.fields).toEqual({ expected: 1, removed: 0 });
  });

  it('is restricted to the service role: no RLS policy lets anyone else hard-delete rows', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA));
    for (const ctx of [bed.ownerA, bed.customer, bed.memberA(), bed.platformAdmin]) {
      const result = await bed.files.purgeDeletedFiles.execute({ graceSeconds: 0 }, ctx);
      expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    }
    const anonymous = await bed.files.purgeDeletedFiles.execute({}, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    // Nothing was touched by the refused runs.
    expect(bed.files.storage.has({ bucket: file.bucket, path: file.path })).toBe(true);
    expect(bed.files.repository.all()).toHaveLength(1);
  });

  it('propagates repository failures from either pass', async () => {
    /** A bed with one purgeable deleted file and one stale intent. */
    async function seeded() {
      const bed = createFilesTestBed();
      const file = await bed.uploadReady(bed.ownerA);
      unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA));
      const pending = unwrapOrThrow(
        await bed.files.requestUpload.execute(
          { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
          bed.ownerA,
        ),
      );
      bed.harness.clock.advance(48 * HOUR);
      return { bed, pending };
    }
    const unexpected = () => Promise.resolve(err(CommonErrors.Unexpected()));
    for (const overrides of [
      { listDeletedBefore: unexpected },
      { listPendingBefore: unexpected },
      { remove: unexpected },
    ]) {
      const { bed } = await seeded();
      const useCase = new PurgeDeletedFilesUseCase({
        ...bed.files.deps,
        repository: withRepositoryOverrides(bed.files.repository, overrides),
      });
      const result = await useCase.execute({ graceSeconds: 0 }, bed.service);
      expect(!result.ok && result.error.code).toBe('UNEXPECTED');
    }
    // The first pass committed; the failing second pass leaves the stale intent for the next run.
    const { bed, pending } = await seeded();
    let calls = 0;
    const secondRemoveFails = new PurgeDeletedFilesUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        remove: (ids) => {
          calls += 1;
          return calls === 1 ? bed.files.repository.remove(ids) : unexpected();
        },
      }),
    });
    const second = await secondRemoveFails.execute({ graceSeconds: 0 }, bed.service);
    expect(!second.ok && second.error.code).toBe('UNEXPECTED');
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([pending.fileId]);
  });
});
