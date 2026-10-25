import { CommonErrors, err, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { DeleteFileUseCase } from './delete-file';
import { createFilesTestBed, withRepositoryOverrides } from '../infrastructure/testing/test-bed';

describe('DeleteFileUseCase', () => {
  it('soft-deletes a ready or pending file and leaves the bytes for the purge job', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    bed.harness.clock.advance(1000);
    const result = await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA);
    expect(result).toEqual({ ok: true, value: undefined });
    expect(bed.files.repository.all()[0]).toMatchObject({
      status: 'deleted',
      deletedAt: bed.harness.clock.now(),
      updatedBy: WELL_KNOWN.ownerA,
      version: 3,
    });
    expect(bed.files.storage.has({ bucket: file.bucket, path: file.path })).toBe(true);
    const pending = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
        bed.ownerA,
      ),
    );
    expect((await bed.files.deleteFile.execute({ fileId: pending.fileId }, bed.ownerA)).ok).toBe(
      true,
    );
    const again = await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('is guarded by write access', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    const unknown = await bed.files.deleteFile.execute(
      { fileId: '00000000-0000-4000-8000-0000000000ff' },
      bed.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('FILE_NOT_FOUND');
    const other = await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerB);
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    const viewer = await bed.files.deleteFile.execute(
      { fileId: file.id },
      bed.memberA({ permissions: [] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const anonymous = await bed.files.deleteFile.execute({ fileId: file.id }, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const member = bed.memberA();
    expect((await bed.files.deleteFile.execute({ fileId: file.id }, member)).ok).toBe(true);
    expect(bed.files.repository.all()[0]?.updatedBy).toBe(member.actorId);
    const avatar = await bed.uploadReady(bed.customer, { purpose: 'avatar' });
    const business = await bed.files.deleteFile.execute({ fileId: avatar.id }, bed.ownerA);
    expect(!business.ok && business.error.code).toBe('FORBIDDEN');
    expect((await bed.files.deleteFile.execute({ fileId: avatar.id }, bed.customer)).ok).toBe(true);
  });

  it('reports a concurrent modification as a conflict', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    const useCase = new DeleteFileUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        save: () => Promise.resolve(err(CommonErrors.Conflict())),
      }),
    });
    const result = await useCase.execute({ fileId: file.id }, bed.ownerA);
    expect(!result.ok && result.error.code).toBe('CONFLICT');
  });
});
