import { CommonErrors, err, ok, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { GetFileUrlUseCase } from './get-file-url';
import { createFilesTestBed, withRepositoryOverrides } from '../infrastructure/testing/test-bed';

describe('GetFileUrlUseCase', () => {
  it('returns a permanent public URL for public files, to anyone', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA, { purpose: 'logo' });
    // Anyone may have the URL of the bytes, even those who may not read the row.
    expect((await bed.files.getFile.execute({ fileId: file.id }, bed.anonymous)).ok).toBe(false);
    const result = await bed.files.getFileUrl.execute({ fileId: file.id }, bed.anonymous);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      fileId: file.id,
      url: `https://files.local/storage/v1/object/public/public-media/${file.path}`,
      visibility: 'public',
      expiresAt: null,
    });
    const sized = await bed.files.getFileUrl.execute(
      { fileId: file.id, transform: { width: 200, quality: 60 } },
      bed.ownerB,
    );
    expect(sized.ok && sized.value.url).toBe(
      `https://files.local/storage/v1/render/image/public/public-media/${file.path}?width=200&quality=60`,
    );
  });

  it('signs private files with the default, requested or capped TTL', async () => {
    const bed = createFilesTestBed({
      config: { defaultSignedUrlTtlSeconds: 60, maxSignedUrlTtlSeconds: 600 },
    });
    const file = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    const byDefault = unwrapOrThrow(
      await bed.files.getFileUrl.execute({ fileId: file.id }, bed.ownerA),
    );
    expect(byDefault).toMatchObject({
      visibility: 'private',
      expiresAt: '2026-04-01T09:01:00.000Z',
    });
    expect(byDefault.url).toContain(`/object/sign/private-docs/${file.path}?token=`);
    expect(unwrapOrThrow(bed.files.storage.resolveSignedUrl(byDefault.url))).toEqual({
      bucket: 'private-docs',
      path: file.path,
    });
    const requested = unwrapOrThrow(
      await bed.files.getFileUrl.execute({ fileId: file.id, expiresInSeconds: 300 }, bed.ownerA),
    );
    expect(requested.expiresAt).toBe('2026-04-01T09:05:00.000Z');
    const capped = unwrapOrThrow(
      await bed.files.getFileUrl.execute({ fileId: file.id, expiresInSeconds: 99_999 }, bed.ownerA),
    );
    expect(capped.expiresAt).toBe('2026-04-01T09:10:00.000Z');
    bed.harness.clock.advance(601_000);
    const expired = bed.files.storage.resolveSignedUrl(capped.url);
    expect(!expired.ok && expired.error.code).toBe('FILE_SIGNED_URL_EXPIRED');
  });

  it('restricts private files to members, owners and admins', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    const anonymous = await bed.files.getFileUrl.execute({ fileId: file.id }, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const stranger = await bed.files.getFileUrl.execute({ fileId: file.id }, bed.ownerB);
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN');
    const viewer = await bed.files.getFileUrl.execute(
      { fileId: file.id },
      bed.memberA({ permissions: [] }),
    );
    expect(viewer.ok).toBe(true);
    const admin = await bed.files.getFileUrl.execute({ fileId: file.id }, bed.platformAdmin);
    expect(admin.ok).toBe(true);
    const claim = await bed.uploadReady(bed.customer, {
      purpose: 'claim_upload',
      organizationId: WELL_KNOWN.organizationA,
    });
    expect((await bed.files.getFileUrl.execute({ fileId: claim.id }, bed.customer)).ok).toBe(true);
    expect((await bed.files.getFileUrl.execute({ fileId: claim.id }, bed.ownerA)).ok).toBe(true);
    const otherBusiness = await bed.files.getFileUrl.execute({ fileId: claim.id }, bed.ownerB);
    expect(!otherBusiness.ok && otherBusiness.error.code).toBe('FORBIDDEN');
  });

  it('refuses pending, deleted and unknown files, and transforms on non-images', async () => {
    const bed = createFilesTestBed();
    const pending = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
        bed.ownerA,
      ),
    );
    const notReady = await bed.files.getFileUrl.execute({ fileId: pending.fileId }, bed.ownerA);
    expect(!notReady.ok && notReady.error.code).toBe('FILE_NOT_READY');
    const pdf = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    const badTransform = await bed.files.getFileUrl.execute(
      { fileId: pdf.id, transform: { width: 10 } },
      bed.ownerA,
    );
    expect(!badTransform.ok && badTransform.error.code).toBe('FILE_INVALID_TRANSFORM');
    const invalid = await bed.files.getFileUrl.execute(
      { fileId: pdf.id, transform: { quality: 5 } },
      bed.ownerA,
    );
    expect(!invalid.ok && invalid.error.code).toBe('FILE_INVALID_TRANSFORM');
    const emptyTransform = await bed.files.getFileUrl.execute(
      { fileId: pdf.id, transform: {} },
      bed.ownerA,
    );
    expect(emptyTransform.ok).toBe(true);
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: pdf.id }, bed.ownerA));
    const deleted = await bed.files.getFileUrl.execute({ fileId: pdf.id }, bed.ownerA);
    expect(!deleted.ok && deleted.error.code).toBe('FILE_NOT_FOUND');
    const unknown = await bed.files.getFileUrl.execute(
      { fileId: '00000000-0000-4000-8000-0000000000ff' },
      bed.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('FILE_NOT_FOUND');
  });

  it('checks access before state, so strangers learn nothing about a file', async () => {
    const bed = createFilesTestBed();
    const pendingInvoice = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'invoice_pdf', contentType: 'application/pdf', sizeBytes: 1 },
        bed.ownerA,
      ),
    );
    const pendingLogo = unwrapOrThrow(
      await bed.files.requestUpload.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 1 },
        bed.ownerA,
      ),
    );
    const deleted = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    unwrapOrThrow(await bed.files.deleteFile.execute({ fileId: deleted.id }, bed.ownerA));
    for (const fileId of [pendingInvoice.fileId, pendingLogo.fileId, deleted.id]) {
      const stranger = await bed.files.getFileUrl.execute({ fileId }, bed.ownerB);
      expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN');
      const anonymous = await bed.files.getFileUrl.execute({ fileId }, bed.anonymous);
      expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    }
    // Anonymous callers get the same answer for a file that does not exist at all.
    const unknown = await bed.files.getFileUrl.execute(
      { fileId: '00000000-0000-4000-8000-0000000000ff' },
      bed.anonymous,
    );
    expect(!unknown.ok && unknown.error.code).toBe('UNAUTHENTICATED');
    // Members still learn the state of their own files.
    const own = await bed.files.getFileUrl.execute({ fileId: pendingLogo.fileId }, bed.ownerA);
    expect(!own.ok && own.error.code).toBe('FILE_NOT_READY');
  });

  it('serves public files from the public lookup without reading the row', async () => {
    const bed = createFilesTestBed();
    const logo = await bed.uploadReady(bed.ownerA, { purpose: 'logo' });
    const rowless = new GetFileUrlUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        findById: () => {
          throw new Error('public URLs must not need the row');
        },
      }),
    });
    const url = unwrapOrThrow(await rowless.execute({ fileId: logo.id }, bed.customer));
    expect(url).toMatchObject({ fileId: logo.id, visibility: 'public', expiresAt: null });
    // The lookup only ever describes images today; a non-image reference refuses transforms.
    const pdfRef = new GetFileUrlUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        findPublicRef: (id) =>
          Promise.resolve(
            ok({
              id,
              ref: { bucket: 'public-media', path: 'x/doc.pdf' },
              contentType: 'application/pdf',
              width: null,
              height: null,
            }),
          ),
      }),
    });
    const refused = await pdfRef.execute(
      { fileId: logo.id, transform: { width: 10 } },
      bed.anonymous,
    );
    expect(!refused.ok && refused.error.code).toBe('FILE_INVALID_TRANSFORM');
    const lookupDown = new GetFileUrlUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        findPublicRef: () => Promise.resolve(err(CommonErrors.Unexpected({ reason: 'db down' }))),
      }),
    });
    const down = await lookupDown.execute({ fileId: logo.id }, bed.anonymous);
    expect(!down.ok && down.error.code).toBe('UNEXPECTED');
  });

  it('still serves a public file that became ready between the lookup and the row read', async () => {
    const bed = createFilesTestBed();
    const logo = await bed.uploadReady(bed.ownerA, { purpose: 'logo' });
    const stale = new GetFileUrlUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        findPublicRef: () => Promise.resolve(ok(null)),
      }),
    });
    const url = unwrapOrThrow(
      await stale.execute({ fileId: logo.id, transform: { width: 32 } }, bed.ownerA),
    );
    expect(url).toMatchObject({ visibility: 'public', expiresAt: null });
    expect(url.url).toContain('width=32');
  });

  it('surfaces storage failures when signing', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    await bed.files.storage.delete({ bucket: file.bucket, path: file.path });
    const result = await bed.files.getFileUrl.execute({ fileId: file.id }, bed.ownerA);
    expect(!result.ok && result.error.code).toBe('FILE_OBJECT_MISSING');
  });
});
