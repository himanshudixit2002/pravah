import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type FileStorage } from '../../domain/ports';
import { type ObjectRef } from '../../domain/types';

/** What every `FileStorage` adapter must satisfy. The factory returns a fresh adapter plus a way to put bytes in. */
export interface FileStorageFixture {
  readonly storage: FileStorage;
  /** Simulates a client that completed the upload described by the target. */
  completeUpload(ref: ObjectRef, body: { sizeBytes: number; contentType: string }): void;
}

const PUBLIC_REF: ObjectRef = {
  bucket: 'public-media',
  path: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo/00000000-0000-4000-8000-000000000001.png',
};
const PRIVATE_REF: ObjectRef = {
  bucket: 'private-docs',
  path: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/invoice_pdf/00000000-0000-4000-8000-000000000002.pdf',
};

/** What every `FileStorage` adapter must satisfy (run with `describeContract`). */
export const fileStorageContract: ContractSuite<FileStorageFixture> = (factory) => {
  it('creates an upload target that names the bucket, path and limits', async () => {
    const { storage } = await factory();
    const target = await storage.createUploadUrl(
      PUBLIC_REF.bucket,
      PUBLIC_REF.path,
      'image/png',
      1024,
    );
    expect(target.ok).toBe(true);
    if (!target.ok) return;
    expect(target.value.url).toContain(PUBLIC_REF.path);
    expect(target.value.token.length).toBeGreaterThan(0);
    expect(target.value.bucket).toBe('public-media');
    expect(target.value.contentType).toBe('image/png');
    expect(target.value.maxBytes).toBe(1024);
    expect(target.value.expiresAt.getTime()).toBeGreaterThan(0);
  });

  it('rejects traversal and absolute paths', async () => {
    const { storage } = await factory();
    for (const path of ['../x.png', '/abs.png', 'a//b.png', '']) {
      const target = await storage.createUploadUrl('public-media', path, 'image/png', 1);
      expect(target.ok).toBe(false);
      if (!target.ok) expect(target.error.code).toBe('FILE_INVALID_PATH');
    }
  });

  it('reports a missing object on finalize and describes it once uploaded', async () => {
    const fixture = await factory();
    const missing = await fixture.storage.finalizeUpload(PRIVATE_REF);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('FILE_OBJECT_MISSING');
    fixture.completeUpload(PRIVATE_REF, { sizeBytes: 321, contentType: 'application/pdf' });
    const info = await fixture.storage.finalizeUpload(PRIVATE_REF);
    expect(info.ok).toBe(true);
    if (!info.ok) return;
    expect(info.value.sizeBytes).toBe(321);
    expect(info.value.contentType).toBe('application/pdf');
  });

  it('signs private objects with an expiry and refuses missing ones', async () => {
    const fixture = await factory();
    const missing = await fixture.storage.getSignedUrl(PRIVATE_REF, 60);
    expect(missing.ok).toBe(false);
    fixture.completeUpload(PRIVATE_REF, { sizeBytes: 1, contentType: 'application/pdf' });
    const signed = await fixture.storage.getSignedUrl(PRIVATE_REF, 60);
    expect(signed.ok).toBe(true);
    if (!signed.ok) return;
    expect(signed.value.url).toContain(PRIVATE_REF.path);
    expect(signed.value.url).toContain('token=');
    expect(signed.value.expiresAt.getTime()).toBeGreaterThan(0);
  });

  it('puts image transforms on signed and public URLs', async () => {
    const fixture = await factory();
    fixture.completeUpload(PUBLIC_REF, { sizeBytes: 1, contentType: 'image/png' });
    const signed = await fixture.storage.getSignedUrl(PUBLIC_REF, 60, { width: 320, quality: 70 });
    expect(signed.ok).toBe(true);
    if (signed.ok) {
      expect(signed.value.url).toContain('width=320');
      expect(signed.value.url).toContain('quality=70');
    }
    const plain = fixture.storage.getPublicUrl(PUBLIC_REF);
    expect(plain).toContain(`/object/public/${PUBLIC_REF.bucket}/`);
    expect(plain).not.toContain('width=');
    const sized = fixture.storage.getPublicUrl(PUBLIC_REF, { width: 100, height: 50 });
    expect(sized).toContain('/render/image/public/');
    expect(sized).toContain('width=100');
    expect(sized).toContain('height=50');
  });

  it('deletes idempotently and copies across buckets', async () => {
    const fixture = await factory();
    expect((await fixture.storage.delete(PRIVATE_REF)).ok).toBe(true);
    fixture.completeUpload(PRIVATE_REF, { sizeBytes: 5, contentType: 'application/pdf' });
    const copyMissing = await fixture.storage.copy(
      { ...PRIVATE_REF, path: 'nope/x.pdf' },
      PUBLIC_REF,
    );
    expect(copyMissing.ok).toBe(false);
    const target: ObjectRef = { bucket: 'public-media', path: 'copied/x.pdf' };
    expect((await fixture.storage.copy(PRIVATE_REF, target)).ok).toBe(true);
    const copied = await fixture.storage.finalizeUpload(target);
    expect(copied.ok).toBe(true);
    if (copied.ok) expect(copied.value.sizeBytes).toBe(5);
    expect((await fixture.storage.delete(PRIVATE_REF)).ok).toBe(true);
    const gone = await fixture.storage.finalizeUpload(PRIVATE_REF);
    expect(gone.ok).toBe(false);
  });
};
