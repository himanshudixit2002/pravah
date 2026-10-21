import { CommonErrors, err, ok, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { PurgeDeletedFilesUseCase } from './purge-deleted-files';
import { FileErrors } from '../domain/errors';
import {
  createFilesTestBed,
  withRepositoryOverrides,
  withStorageOverrides,
} from '../infrastructure/testing/test-bed';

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
    expect(result).toEqual({ ok: true, value: { purged: 1, failed: [] } });
    expect(bed.files.storage.has({ bucket: old.bucket, path: old.path })).toBe(false);
    expect(bed.files.storage.has({ bucket: recent.bucket, path: recent.path })).toBe(true);
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([recent.id, alive.id]);
    const everything = await bed.files.purgeDeletedFiles.execute(
      { graceSeconds: 0, limit: 10 },
      bed.platformAdmin,
    );
    expect(everything.ok && everything.value.purged).toBe(1);
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([alive.id]);
    const nothing = await bed.files.purgeDeletedFiles.execute({ graceSeconds: 0 }, bed.service);
    expect(nothing.ok && nothing.value).toEqual({ purged: 0, failed: [] });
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
    expect(result.ok && result.value).toEqual({ purged: 1, failed: [stuck.id] });
    expect(bed.files.repository.all().map((r) => r.id)).toEqual([stuck.id]);
    expect(bed.harness.logger.records.some((r) => r.message === 'files.purge_failed')).toBe(true);
  });

  it('is restricted to the service role and platform admins', async () => {
    const bed = createFilesTestBed();
    for (const ctx of [bed.ownerA, bed.customer, bed.anonymous, bed.memberA()]) {
      const result = await bed.files.purgeDeletedFiles.execute({}, ctx);
      expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    }
  });

  it('propagates repository failures', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA));
    const listFails = new PurgeDeletedFilesUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        listDeletedBefore: () => Promise.resolve(err(CommonErrors.Unexpected())),
      }),
    });
    const listed = await listFails.execute({ graceSeconds: 0 }, bed.service);
    expect(!listed.ok && listed.error.code).toBe('UNEXPECTED');
    const removeFails = new PurgeDeletedFilesUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        remove: () => Promise.resolve(err(CommonErrors.Unexpected())),
      }),
    });
    const removed = await removeFails.execute({ graceSeconds: 0 }, bed.service);
    expect(!removed.ok && removed.error.code).toBe('UNEXPECTED');
  });
});
