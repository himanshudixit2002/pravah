import { CommonErrors, err, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { createStorageQuotaPolicy } from '../domain/quota';
import { RequestUploadUseCase } from './request-upload';
import { FileErrors } from '../domain/errors';
import {
  CUSTOMER_USER,
  createFilesTestBed,
  withRepositoryOverrides,
  withStorageOverrides,
} from '../infrastructure/testing/test-bed';

describe('RequestUploadUseCase', () => {
  it('creates a pending organization file with a signed upload target', async () => {
    const bed = createFilesTestBed();
    const result = await bed.files.requestUpload.execute(
      { purpose: 'product_image', contentType: 'image/png', sizeBytes: 2048, fileName: 'chai.png' },
      bed.ownerA,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.uploadUrl).toContain(
      `/object/upload/sign/public-media/${WELL_KNOWN.organizationA}/product_image/00000000-0000-4000-8000-000000000001.png?token=`,
    );
    expect(result.value).toMatchObject({
      fileId: '00000000-0000-4000-8000-000000000001',
      token: 'upload-1',
      bucket: 'public-media',
      path: `${WELL_KNOWN.organizationA}/product_image/00000000-0000-4000-8000-000000000001.png`,
      contentType: 'image/png',
      maxBytes: 10 * 1024 * 1024,
      expiresAt: '2026-04-01T11:00:00.000Z',
    });
    const row = bed.files.repository.all()[0];
    expect(row).toMatchObject({
      status: 'pending',
      organizationId: WELL_KNOWN.organizationA,
      ownerUserId: null,
      ownerType: 'organization',
      ownerId: WELL_KNOWN.organizationA,
      sizeBytes: 2048,
      fileName: 'chai.png',
      createdBy: WELL_KNOWN.ownerA,
      createdAt: bed.harness.clock.now(),
    });
    expect(bed.harness.logger.records.some((r) => r.message === 'files.upload_requested')).toBe(
      true,
    );
  });

  it('attaches to an explicit owner immediately', async () => {
    const bed = createFilesTestBed();
    const result = await bed.files.requestUpload.execute(
      {
        purpose: 'invoice_pdf',
        contentType: 'application/pdf',
        sizeBytes: 10,
        owner: { ownerType: 'invoice', ownerId: 'inv-1' },
      },
      bed.ownerA,
    );
    expect(result.ok && result.value.bucket).toBe('private-docs');
    expect(bed.files.repository.all()[0]).toMatchObject({
      ownerType: 'invoice',
      ownerId: 'inv-1',
      visibility: 'private',
    });
    const bad = await bed.files.requestUpload.execute(
      {
        purpose: 'invoice_pdf',
        contentType: 'application/pdf',
        sizeBytes: 10,
        owner: { ownerType: 'Invoice', ownerId: 'x' },
      },
      bed.ownerA,
    );
    expect(!bad.ok && bad.error.code).toBe('FILE_INVALID_OWNER');
  });

  it('applies the validation matrix before touching storage', async () => {
    const bed = createFilesTestBed();
    const type = await bed.files.requestUpload.execute(
      { purpose: 'logo', contentType: 'application/pdf', sizeBytes: 1 },
      bed.ownerA,
    );
    expect(!type.ok && type.error.code).toBe('FILE_UNSUPPORTED_CONTENT_TYPE');
    const size = await bed.files.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 11 * 1024 * 1024 },
      bed.ownerA,
    );
    expect(!size.ok && size.error.code).toBe('FILE_TOO_LARGE');
    expect(bed.files.repository.all()).toHaveLength(0);
  });

  it('requires an organization and file.upload for organization purposes', async () => {
    const bed = createFilesTestBed();
    const input = { purpose: 'logo' as const, contentType: 'image/png', sizeBytes: 1 };
    const anonymous = await bed.files.requestUpload.execute(input, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const noOrg = await bed.files.requestUpload.execute(input, bed.customer);
    expect(!noOrg.ok && noOrg.error.code).toBe('FORBIDDEN');
    const viewer = await bed.files.requestUpload.execute(
      input,
      bed.memberA({ permissions: ['product.view'] }),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    if (!viewer.ok) expect(viewer.error.details).toEqual({ permission: 'file.upload' });
    const uploader = await bed.files.requestUpload.execute(input, bed.memberA());
    expect(uploader.ok).toBe(true);
  });

  it('lets a signed-in user upload user-owned purposes without an organization', async () => {
    const bed = createFilesTestBed();
    const avatar = await bed.files.requestUpload.execute(
      { purpose: 'avatar', contentType: 'image/jpeg', sizeBytes: 5 },
      bed.customer,
    );
    expect(avatar.ok).toBe(true);
    if (avatar.ok)
      expect(avatar.value.path).toBe(
        `users/${CUSTOMER_USER}/avatar/00000000-0000-4000-8000-000000000001.jpg`,
      );
    const claim = await bed.files.requestUpload.execute(
      {
        purpose: 'claim_upload',
        contentType: 'application/pdf',
        sizeBytes: 5,
        organizationId: WELL_KNOWN.organizationA,
      },
      bed.customer,
    );
    expect(claim.ok).toBe(true);
    const rows = bed.files.repository.all();
    expect(rows[0]).toMatchObject({
      ownerUserId: CUSTOMER_USER,
      organizationId: null,
      ownerType: 'user',
      ownerId: CUSTOMER_USER,
    });
    expect(rows[1]).toMatchObject({
      ownerUserId: CUSTOMER_USER,
      organizationId: WELL_KNOWN.organizationA,
      bucket: 'private-docs',
    });
    // A member uploading an avatar gets a user file too, not an organization one.
    const memberAvatar = await bed.files.requestUpload.execute(
      { purpose: 'avatar', contentType: 'image/png', sizeBytes: 1 },
      bed.ownerA,
    );
    expect(memberAvatar.ok).toBe(true);
    expect(bed.files.repository.all()[2]).toMatchObject({
      ownerUserId: WELL_KNOWN.ownerA,
      organizationId: null,
    });
    const anonymous = await bed.files.requestUpload.execute(
      { purpose: 'avatar', contentType: 'image/png', sizeBytes: 1 },
      bed.anonymous,
    );
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });

  it('enforces the organization quota over pending and ready files', async () => {
    const bed = createFilesTestBed({ quota: createStorageQuotaPolicy({ defaultBytes: 1500 }) });
    await bed.uploadReady(bed.ownerA, { sizeBytes: 1000 });
    const pending = await bed.files.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 400 },
      bed.ownerA,
    );
    expect(pending.ok).toBe(true);
    const over = await bed.files.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 101 },
      bed.ownerA,
    );
    expect(!over.ok && over.error.code).toBe('FILE_QUOTA_EXCEEDED');
    if (!over.ok)
      expect(over.error.details).toEqual({ usedBytes: 1400, limitBytes: 1500, incomingBytes: 101 });
    const fits = await bed.files.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 100 },
      bed.ownerA,
    );
    expect(fits.ok).toBe(true);
    // User-owned uploads neither count nor are capped.
    const avatar = await bed.files.requestUpload.execute(
      { purpose: 'avatar', contentType: 'image/png', sizeBytes: 5000 },
      bed.ownerA,
    );
    expect(avatar.ok).toBe(true);
    const unlimited = createFilesTestBed({
      quota: createStorageQuotaPolicy({ resolve: () => Promise.resolve(null) }),
    });
    const big = await unlimited.files.requestUpload.execute(
      { purpose: 'import', contentType: 'text/csv', sizeBytes: 50 * 1024 * 1024 },
      unlimited.ownerA,
    );
    expect(big.ok).toBe(true);
  });

  it('writes the pending row before asking storage for the upload URL', async () => {
    const bed = createFilesTestBed();
    const rowsWhenSigning: string[][] = [];
    const useCase = new RequestUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        createUploadUrl: (bucket, path, contentType, maxBytes) => {
          // What the storage insert policy checks: a pending intent already names this path.
          rowsWhenSigning.push(
            bed.files.repository
              .all()
              .filter((r) => r.status === 'pending' && r.bucket === bucket)
              .map((r) => r.path),
          );
          return bed.files.storage.createUploadUrl(bucket, path, contentType, maxBytes);
        },
      }),
    });
    const result = unwrapOrThrow(
      await useCase.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
        bed.ownerA,
      ),
    );
    expect(rowsWhenSigning).toEqual([[result.path]]);
  });

  it('withdraws an intent whose URL could not be minted, releasing its quota at once', async () => {
    const bed = createFilesTestBed({ quota: createStorageQuotaPolicy({ defaultBytes: 100 }) });
    const storageDown = new RequestUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        createUploadUrl: () => Promise.resolve(err(FileErrors.StorageFailure())),
      }),
    });
    const input = { purpose: 'logo' as const, contentType: 'image/png', sizeBytes: 100 };
    const failed = await storageDown.execute(input, bed.ownerA);
    expect(!failed.ok && failed.error.code).toBe('FILE_STORAGE_FAILURE');
    expect(bed.files.repository.all()).toMatchObject([
      { status: 'deleted', deletedAt: bed.harness.clock.now(), updatedBy: WELL_KNOWN.ownerA },
    ]);
    // The full quota is available again for the retry.
    expect((await bed.files.requestUpload.execute(input, bed.ownerA)).ok).toBe(true);
    expect(
      bed.harness.logger.records.some((r) => r.message === 'files.upload_intent_orphaned'),
    ).toBe(false);
  });

  it('leaves an intent it cannot withdraw to the stale-intent sweep, and says so', async () => {
    const bed = createFilesTestBed();
    const useCase = new RequestUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        createUploadUrl: () => Promise.resolve(err(FileErrors.StorageFailure())),
      }),
      repository: withRepositoryOverrides(bed.files.repository, {
        save: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      }),
    });
    const failed = await useCase.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
      bed.ownerA,
    );
    expect(!failed.ok && failed.error.code).toBe('FILE_STORAGE_FAILURE');
    expect(bed.files.repository.all()[0]?.status).toBe('pending');
    const warning = bed.harness.logger.records.find(
      (r) => r.message === 'files.upload_intent_orphaned',
    );
    expect(warning?.level).toBe('warn');
    expect(warning?.fields).toMatchObject({ code: 'UNEXPECTED' });
  });

  it('propagates storage and repository failures', async () => {
    const bed = createFilesTestBed();
    const input = { purpose: 'logo' as const, contentType: 'image/png', sizeBytes: 1 };
    const first = unwrapOrThrow(await bed.files.requestUpload.execute(input, bed.ownerA));
    // Same id again (reset generator) collides on the path: the repository refuses it.
    bed.ids.reset();
    const dup = await bed.files.requestUpload.execute(input, bed.ownerA);
    expect(!dup.ok && dup.error.code).toBe('CONFLICT');
    expect(first.fileId).toBe('00000000-0000-4000-8000-000000000001');
    const storageDown = new RequestUploadUseCase({
      ...bed.files.deps,
      storage: withStorageOverrides(bed.files.storage, {
        createUploadUrl: () => Promise.resolve(err(FileErrors.StorageFailure())),
      }),
    });
    const noUrl = await storageDown.execute(input, bed.ownerA);
    expect(!noUrl.ok && noUrl.error.code).toBe('FILE_STORAGE_FAILURE');
    const insertDown = new RequestUploadUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        insert: () => Promise.resolve(err(CommonErrors.Forbidden())),
      }),
      storage: withStorageOverrides(bed.files.storage, {
        createUploadUrl: () => {
          throw new Error('no URL may be minted for a refused intent');
        },
      }),
    });
    const refused = await insertDown.execute(input, bed.ownerA);
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    const quotaDown = new RequestUploadUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        quotaUsed: () => Promise.resolve(err(CommonErrors.Unexpected())),
      }),
    });
    const noQuota = await quotaDown.execute(input, bed.ownerA);
    expect(!noQuota.ok && noQuota.error.code).toBe('UNEXPECTED');
  });
});
