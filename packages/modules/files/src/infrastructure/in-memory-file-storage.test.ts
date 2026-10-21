import { FixedClock } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { InMemoryFileStorage, fnv1a } from './in-memory-file-storage';
import { type ObjectRef } from '../domain/types';

const REF: ObjectRef = { bucket: 'private-docs', path: 'org/invoice_pdf/a.pdf' };

describe('InMemoryFileStorage signed URL expiry', () => {
  it('rejects an upload after the signed upload URL expired', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const storage = new InMemoryFileStorage(clock, { uploadUrlTtlSeconds: 60 });
    const target = await storage.createUploadUrl(REF.bucket, REF.path, 'application/pdf', 100);
    if (!target.ok) throw new Error('expected target');
    expect(target.value.expiresAt.toISOString()).toBe('2026-04-01T09:01:00.000Z');
    clock.advance(60_000);
    expect(storage.upload(target.value.token, { sizeBytes: 1 }).ok).toBe(true);
    const again = await storage.createUploadUrl(REF.bucket, 'org/b.pdf', 'application/pdf', 100);
    if (!again.ok) throw new Error('expected target');
    clock.advance(60_001);
    const expired = storage.upload(again.value.token, { sizeBytes: 1 });
    expect(!expired.ok && expired.error.code).toBe('FILE_SIGNED_URL_EXPIRED');
    const reused = storage.upload(again.value.token, { sizeBytes: 1 });
    expect(!reused.ok && reused.error.code).toBe('NOT_FOUND');
    expect(storage.has({ bucket: REF.bucket, path: 'org/b.pdf' })).toBe(false);
  });

  it('enforces the per-target size cap and single use, and records checksums of bytes', async () => {
    const clock = new FixedClock();
    const storage = new InMemoryFileStorage(clock);
    const target = await storage.createUploadUrl(REF.bucket, REF.path, 'application/pdf', 3);
    if (!target.ok) throw new Error('expected target');
    const tooBig = storage.upload(target.value.url, { bytes: new Uint8Array(4) });
    expect(!tooBig.ok && tooBig.error.code).toBe('FILE_TOO_LARGE');
    expect(storage.upload(target.value.url, { bytes: new Uint8Array([1, 2, 3]) }).ok).toBe(true);
    expect(storage.get(REF)).toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      sizeBytes: 3,
      contentType: 'application/pdf',
      checksum: fnv1a(new Uint8Array([1, 2, 3])),
    });
    const reuse = storage.upload(target.value.url, { bytes: new Uint8Array([1]) });
    expect(!reuse.ok && reuse.error.code).toBe('NOT_FOUND');
    expect(storage.upload('garbage', { sizeBytes: 1 }).ok).toBe(false);
    expect(storage.upload('https://x/y?other=1', { sizeBytes: 1 }).ok).toBe(false);
    expect(storage.upload('https://x/y?token=', { sizeBytes: 1 }).ok).toBe(false);
    const empty = await storage.createUploadUrl('public-media', 'e/empty.png', 'image/png', 10);
    if (!empty.ok) throw new Error('expected target');
    expect(storage.upload(empty.value.token).ok).toBe(true);
    expect(storage.get({ bucket: 'public-media', path: 'e/empty.png' })).toMatchObject({
      sizeBytes: 0,
      checksum: null,
    });
    expect(storage.objectCount).toBe(2);
    expect(fnv1a(new Uint8Array())).toBe('811c9dc5');
    expect(fnv1a(new Uint8Array([0x61]))).toBe('e40c292c');
  });

  it('resolves signed download URLs until they expire', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const storage = new InMemoryFileStorage(clock);
    storage.putObject(REF, { contentType: 'application/pdf', sizeBytes: 9 });
    const signed = await storage.getSignedUrl(REF, 30, { width: 10 });
    if (!signed.ok) throw new Error('expected signed url');
    expect(signed.value.expiresAt.toISOString()).toBe('2026-04-01T09:00:30.000Z');
    expect(signed.value.url).toContain(
      '/render/image/sign/private-docs/org/invoice_pdf/a.pdf?token=sig-1&expires=',
    );
    expect(signed.value.url).toContain('&width=10');
    expect(storage.resolveSignedUrl(signed.value.url)).toEqual({ ok: true, value: REF });
    clock.advance(30_000);
    expect(storage.resolveSignedUrl(signed.value.url).ok).toBe(true);
    clock.advance(1);
    const expired = storage.resolveSignedUrl(signed.value.url);
    expect(!expired.ok && expired.error.code).toBe('FILE_SIGNED_URL_EXPIRED');
    expect(storage.resolveSignedUrl('https://x/?token=unknown').ok).toBe(false);
    expect(storage.resolveSignedUrl('https://x/').ok).toBe(false);
    const fresh = await storage.getSignedUrl(REF, 30);
    if (!fresh.ok) throw new Error('expected signed url');
    await storage.delete(REF);
    const gone = storage.resolveSignedUrl(fresh.value.url);
    expect(!gone.ok && gone.error.code).toBe('FILE_OBJECT_MISSING');
    expect(storage.getPublicUrl({ bucket: 'public-media', path: 'a/b.png' })).toBe(
      'https://files.local/storage/v1/object/public/public-media/a/b.png',
    );
  });

  it('seeds objects with explicit or derived checksums', () => {
    const storage = new InMemoryFileStorage(new FixedClock());
    storage.putObject(REF, { contentType: 'application/pdf', checksum: 'given' });
    expect(storage.get(REF)).toMatchObject({ sizeBytes: 0, checksum: 'given' });
    storage.putObject(REF, { contentType: 'application/pdf', bytes: new Uint8Array([9]) });
    expect(storage.get(REF)).toMatchObject({ sizeBytes: 1, checksum: fnv1a(new Uint8Array([9])) });
    const copied = storage.copy(REF, { bucket: 'public-media', path: '../bad' });
    return copied.then((r) => expect(!r.ok && r.error.code).toBe('FILE_INVALID_PATH'));
  });
});
