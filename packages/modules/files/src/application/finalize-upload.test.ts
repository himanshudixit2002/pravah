import { CommonErrors, err, ok, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { FinalizeUploadUseCase } from './finalize-upload';
import { FileErrors } from '../domain/errors';
import {
  createFilesTestBed,
  withRepositoryOverrides,
  withStorageOverrides,
} from '../infrastructure/testing/test-bed';

async function requested(bed: ReturnType<typeof createFilesTestBed>, sizeBytes = 1000) {
  return unwrapOrThrow(
    await bed.files.requestUpload.execute(
      { purpose: 'product_image', contentType: 'image/png', sizeBytes },
      bed.ownerA,
    ),
  );
}

describe('FinalizeUploadUseCase', () => {
  it('marks the file ready with storage-reported size, dimensions and checksum, and publishes FileUploaded', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed);
    unwrapOrThrow(
      bed.files.storage.upload(request.uploadUrl, {
        bytes: new Uint8Array([1, 2, 3]),
        contentType: 'image/png',
      }),
    );
    bed.harness.clock.advance(60_000);
    const result = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId, sizeBytes: 999, width: 640, height: 480 },
      bed.ownerA,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      id: request.fileId,
      status: 'ready',
      sizeBytes: 3,
      width: 640,
      height: 480,
      version: 2,
      updatedAt: '2026-04-01T09:01:00.000Z',
    });
    expect(typeof result.value.checksum).toBe('string');
    const events = bed.harness.bus.ofName('FileUploaded');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      organizationId: WELL_KNOWN.organizationA,
      fileId: request.fileId,
      ownerType: 'organization',
      ownerId: WELL_KNOWN.organizationA,
      contentType: 'image/png',
      sizeBytes: 3,
      visibility: 'public',
    });
    expect(events[0]?.correlationId).toBe('corr-test');
    expect(events[0]?.actorId).toBe(WELL_KNOWN.ownerA);
    expect(events[0]?.id).toBe('00000000-0000-4000-8000-000000000002');
  });

  it('is idempotent once ready and uses the client checksum when storage has none', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed);
    unwrapOrThrow(bed.files.storage.upload(request.token, { sizeBytes: 500 }));
    const first = unwrapOrThrow(
      await bed.files.finalizeUpload.execute(
        { fileId: request.fileId, checksum: 'client-sum' },
        bed.ownerA,
      ),
    );
    expect(first).toMatchObject({
      sizeBytes: 500,
      checksum: 'client-sum',
      width: null,
      height: null,
    });
    const second = await bed.files.finalizeUpload.execute({ fileId: request.fileId }, bed.ownerA);
    expect(second.ok && second.value).toEqual(first);
    expect(bed.harness.bus.ofName('FileUploaded')).toHaveLength(1);
  });

  it('fails when the bytes never arrived, keeping the row pending', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed);
    const result = await bed.files.finalizeUpload.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!result.ok && result.error.code).toBe('FILE_OBJECT_MISSING');
    expect(bed.files.repository.all()[0]?.status).toBe('pending');
    expect(bed.harness.bus.published).toHaveLength(0);
  });

  it('rejects oversized bytes and mismatched content types reported by storage', async () => {
    const bed = createFilesTestBed();
    const big = await requested(bed);
    bed.files.storage.putObject(
      { bucket: big.bucket, path: big.path },
      { sizeBytes: 10 * 1024 * 1024 + 1, contentType: 'image/png' },
    );
    const tooLarge = await bed.files.finalizeUpload.execute({ fileId: big.fileId }, bed.ownerA);
    expect(!tooLarge.ok && tooLarge.error.code).toBe('FILE_TOO_LARGE');
    const wrong = await requested(bed);
    bed.files.storage.putObject(
      { bucket: wrong.bucket, path: wrong.path },
      { sizeBytes: 10, contentType: 'application/pdf' },
    );
    const mismatch = await bed.files.finalizeUpload.execute({ fileId: wrong.fileId }, bed.ownerA);
    expect(!mismatch.ok && mismatch.error.code).toBe('FILE_CONTENT_TYPE_MISMATCH');
    for (const row of bed.files.repository.all()) expect(row.status).toBe('pending');
  });

  it('falls back to the declared size when storage reports none', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed, 777);
    bed.files.storage.putObject(
      { bucket: request.bucket, path: request.path },
      { contentType: 'image/png' },
    );
    const noSize = withStorageOverrides(bed.files.storage, {
      finalizeUpload: () =>
        Promise.resolve(ok({ sizeBytes: null, contentType: null, checksum: null })),
    });
    const useCase = new FinalizeUploadUseCase({ ...bed.files.deps, storage: noSize });
    const fromClient = await useCase.execute(
      { fileId: request.fileId, sizeBytes: 123 },
      bed.ownerA,
    );
    expect(fromClient.ok && fromClient.value.sizeBytes).toBe(123);
    const again = await requested(bed, 555);
    const declared = await useCase.execute({ fileId: again.fileId }, bed.ownerA);
    expect(declared.ok && declared.value.sizeBytes).toBe(555);
  });

  it('checks ownership and permissions and reports unknown or deleted files', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed);
    unwrapOrThrow(bed.files.storage.upload(request.token, { sizeBytes: 1 }));
    const unknown = await bed.files.finalizeUpload.execute(
      { fileId: '00000000-0000-4000-8000-00000000ffff' },
      bed.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('FILE_NOT_FOUND');
    const other = await bed.files.finalizeUpload.execute({ fileId: request.fileId }, bed.ownerB);
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    const viewer = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId },
      bed.memberA({ permissions: ['product.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const anonymous = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId },
      bed.anonymous,
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const admin = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId },
      bed.platformAdmin,
    );
    expect(admin.ok).toBe(true);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: request.fileId }, bed.ownerA));
    const deleted = await bed.files.finalizeUpload.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!deleted.ok && deleted.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('lets a customer finalize their own claim upload', async () => {
    const bed = createFilesTestBed();
    const request = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        {
          purpose: 'claim_upload',
          contentType: 'image/jpeg',
          sizeBytes: 10,
          organizationId: WELL_KNOWN.organizationA,
        },
        bed.customer,
      ),
    );
    unwrapOrThrow(bed.files.storage.upload(request.token, { sizeBytes: 10 }));
    const byBusiness = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId },
      bed.ownerA,
    );
    expect(!byBusiness.ok && byBusiness.error.code).toBe('FORBIDDEN');
    const byCustomer = await bed.files.finalizeUpload.execute(
      { fileId: request.fileId },
      bed.customer,
    );
    expect(byCustomer.ok && byCustomer.value.status).toBe('ready');
    expect(bed.harness.bus.ofName('FileUploaded')[0]?.payload.ownerType).toBe('user');
  });

  it('propagates domain, storage and repository failures', async () => {
    const bed = createFilesTestBed();
    const request = await requested(bed);
    const negative = new FinalizeUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        finalizeUpload: () =>
          Promise.resolve(ok({ sizeBytes: -5, contentType: null, checksum: null })),
      }),
    });
    const invalid = await negative.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const broken = new FinalizeUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        finalizeUpload: () => Promise.resolve(err(FileErrors.StorageFailure())),
      }),
    });
    const storageDown = await broken.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!storageDown.ok && storageDown.error.code).toBe('FILE_STORAGE_FAILURE');
    unwrapOrThrow(bed.files.storage.upload(request.token, { sizeBytes: 1 }));
    const stale = new FinalizeUploadUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        finalize: () => Promise.resolve(err(CommonErrors.Conflict())),
        findById: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      }),
    });
    const dbDown = await stale.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!dbDown.ok && dbDown.error.code).toBe('UNEXPECTED');
    const conflict = new FinalizeUploadUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        finalize: () => Promise.resolve(err(CommonErrors.Conflict())),
      }),
    });
    const conflicted = await conflict.execute({ fileId: request.fileId }, bed.ownerA);
    expect(!conflicted.ok && conflicted.error.code).toBe('CONFLICT');
  });
});
