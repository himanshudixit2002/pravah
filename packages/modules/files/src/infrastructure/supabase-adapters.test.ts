import { FixedClock, asId, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { pendingFile } from './__contracts__/file-repository.contract';
import { createSupabaseFiles } from './factories';
import { SupabaseFileRepository } from './supabase-file-repository';
import { SUPABASE_UPLOAD_URL_TTL_SECONDS, SupabaseFileStorage } from './supabase-file-storage';
import {
  createFailingSupabase,
  createFakeFilesTable,
  createFakeSupabase,
} from './testing/fake-supabase-client';
import { type ObjectRef } from '../domain/types';

const REF: ObjectRef = { bucket: 'private-docs', path: 'org/invoice_pdf/a.pdf' };

describe('SupabaseFileStorage', () => {
  it('derives expiry from the clock and maps transforms and etags', async () => {
    const clock = new FixedClock('2026-04-01T09:00:00.000Z');
    const fake = createFakeSupabase({});
    const storage = new SupabaseFileStorage(fake.client, clock);
    const target = unwrapOrThrow(
      await storage.createUploadUrl(REF.bucket, REF.path, 'application/pdf', 5),
    );
    expect(target.expiresAt.getTime()).toBe(
      clock.now().getTime() + SUPABASE_UPLOAD_URL_TTL_SECONDS * 1000,
    );
    expect(target.token).toBe('tok-1');
    fake.storage.put(REF.bucket, REF.path, {
      size: 42,
      contentType: 'application/pdf',
      etag: 'abc',
    });
    expect(unwrapOrThrow(await storage.finalizeUpload(REF))).toEqual({
      sizeBytes: 42,
      contentType: 'application/pdf',
      checksum: 'abc',
    });
    const signed = unwrapOrThrow(
      await storage.getSignedUrl(REF, 90, {
        width: 1,
        height: 2,
        resize: 'fill',
        quality: 50,
        format: 'origin',
      }),
    );
    expect(signed.expiresAt.toISOString()).toBe('2026-04-01T09:01:30.000Z');
    expect(signed.url).toContain('width=1&height=2&resize=fill&quality=50&format=origin');
    expect(storage.getPublicUrl({ bucket: 'public-media', path: 'x.png' })).toBe(
      'https://fake.supabase.co/storage/v1/object/public/public-media/x.png',
    );
    expect(storage.getPublicUrl({ bucket: 'public-media', path: 'x.png' }, { width: 5 })).toContain(
      '/render/image/public/public-media/x.png?width=5',
    );
    const badCopy = await storage.copy(REF, { bucket: 'public-media', path: '../x' });
    expect(!badCopy.ok && badCopy.error.code).toBe('FILE_INVALID_PATH');
  });

  it('maps storage failures from every call', async () => {
    const failing = createFakeSupabase({});
    const boom = { message: 'Internal error', statusCode: '500' };
    const bucket = {
      createSignedUploadUrl: () => Promise.resolve({ data: null, error: boom }),
      info: () => Promise.resolve({ data: null, error: boom }),
      createSignedUrl: () => Promise.resolve({ data: null, error: boom }),
      remove: () => Promise.resolve({ data: null, error: boom }),
      copy: () => Promise.resolve({ data: null, error: boom }),
    };
    (failing.storage as unknown as { from: () => typeof bucket }).from = () => bucket;
    const storage = new SupabaseFileStorage(failing.client, new FixedClock());
    for (const result of [
      await storage.createUploadUrl(REF.bucket, REF.path, 'application/pdf', 1),
      await storage.finalizeUpload(REF),
      await storage.getSignedUrl(REF, 1),
      await storage.delete(REF),
      await storage.copy(REF, { bucket: 'public-media', path: 'ok.pdf' }),
    ]) {
      expect(!result.ok && result.error.code).toBe('FILE_STORAGE_FAILURE');
    }
  });
});

describe('SupabaseFileRepository error paths', () => {
  it('maps PostgREST and RPC failures', async () => {
    const clock = new FixedClock();
    const files = createFakeFilesTable(clock, (row) =>
      row.purpose === 'other'
        ? { message: 'new row violates check constraint', code: '23514' }
        : null,
    );
    const fake = createFakeSupabase({ files });
    const repository = new SupabaseFileRepository(fake.client);
    const rejected = await repository.insert(pendingFile({ purpose: 'other' }));
    expect(!rejected.ok && rejected.error.code).toBe('VALIDATION_FAILED');
    const file = pendingFile();
    expect((await repository.insert(file)).ok).toBe(true);
    const noRpc = await repository.finalize(file);
    expect(!noRpc.ok && noRpc.error.code).toBe('UNEXPECTED');
    const quota = await repository.quotaUsed(asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
    expect(!quota.ok && quota.error.code).toBe('UNEXPECTED');
    fake.rpcs.set('files_quota_used', () => ({ data: 'not-a-number', error: null }));
    const badQuota = await repository.quotaUsed(asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
    expect(!badQuota.ok && badQuota.error.code).toBe('UNEXPECTED');
    fake.rpcs.set('files_quota_used', () => ({ data: '12', error: null }));
    const okQuota = await repository.quotaUsed(asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
    expect(okQuota.ok && okQuota.value).toBe(12);
    fake.rpcs.set('files_finalize', () => ({
      data: null,
      error: { message: 'FORBIDDEN: file.upload required' },
    }));
    const forbidden = await repository.finalize(file);
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    fake.rpcs.set('files_finalize', () => ({ data: { id: 'garbage' }, error: null }));
    const garbage = await repository.finalize(file);
    expect(!garbage.ok && garbage.error.code).toBe('UNEXPECTED');
    files.rows[0] = { ...files.rows[0], bucket: 'broken' };
    const corrupt = await repository.findById(file.id);
    expect(!corrupt.ok && corrupt.error.code).toBe('UNEXPECTED');
    const corruptList = await repository.listForOwner({
      organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      ownerType: 'organization',
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      page: { limit: 5 },
    });
    expect(!corruptList.ok && corruptList.error.code).toBe('UNEXPECTED');
  });

  it('surfaces query errors from the client', async () => {
    const fake = createFakeSupabase({});
    const repository = new SupabaseFileRepository(fake.client);
    const file = pendingFile();
    await expect(repository.findById(file.id)).rejects.toThrow('fake table missing');
  });

  it('maps failures from every table query', async () => {
    const repository = new SupabaseFileRepository(
      createFailingSupabase({ message: 'permission denied', code: '42501' }),
    );
    const file = pendingFile();
    const org = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    for (const result of [
      await repository.insert(file),
      await repository.findById(file.id),
      await repository.finalize(file),
      await repository.save(file),
      await repository.listForOwner({
        organizationId: org,
        ownerType: 'organization',
        ownerId: org,
        page: { limit: 1 },
      }),
      await repository.quotaUsed(org),
      await repository.listDeletedBefore(new Date(), 1),
      await repository.remove([file.id]),
    ]) {
      expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    }
  });

  it('treats a non-array delete response as nothing removed', async () => {
    const fake = createFakeSupabase({ files: createFakeFilesTable(new FixedClock()) });
    const repository = new SupabaseFileRepository(fake.client);
    const removed = await repository.remove([pendingFile().id]);
    expect(removed.ok && removed.value).toBe(0);
  });
});

describe('SupabaseFileStorage sparse responses', () => {
  it('copes with storage omitting optional fields or data', async () => {
    const fake = createFakeSupabase({});
    const bucket = {
      createSignedUploadUrl: () => Promise.resolve({ data: null, error: null }),
      info: () => Promise.resolve({ data: {}, error: null }),
      createSignedUrl: () => Promise.resolve({ data: null, error: null }),
      remove: () => Promise.resolve({ data: [], error: null }),
      copy: () => Promise.resolve({ data: { path: 'x' }, error: null }),
    };
    (fake.storage as unknown as { from: () => typeof bucket }).from = () => bucket;
    const storage = new SupabaseFileStorage(fake.client, new FixedClock());
    const noUrl = await storage.createUploadUrl(REF.bucket, REF.path, 'application/pdf', 1);
    expect(!noUrl.ok && noUrl.error.code).toBe('FILE_STORAGE_FAILURE');
    expect(unwrapOrThrow(await storage.finalizeUpload(REF))).toEqual({
      sizeBytes: null,
      contentType: null,
      checksum: null,
    });
    const noSigned = await storage.getSignedUrl(REF, 1);
    expect(!noSigned.ok && noSigned.error.code).toBe('FILE_STORAGE_FAILURE');
    expect((await storage.delete(REF)).ok).toBe(true);
    expect((await storage.copy(REF, { bucket: 'public-media', path: 'ok.pdf' })).ok).toBe(true);
    const module = createSupabaseFiles({
      client: fake.client,
      ids: { next: () => asId('00000000-0000-4000-8000-000000000001') },
    });
    expect(module.deps.storage).toBeInstanceOf(SupabaseFileStorage);
  });
});
