import { createClient } from '@supabase/supabase-js';
import {
  SequentialIdGenerator,
  createActorContext,
  unwrapOrThrow,
  type ActorContext,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { createSupabaseFiles } from './factories';
import { asDbClientLike, asStorageClientLike } from './supabase-client';
import { SupabaseFileRepository } from './supabase-file-repository';
import { SupabaseFileStorage } from './supabase-file-storage';
import { registerFilesRpcs } from './testing/fake-files-rpcs';
import {
  createFakeFilesTable,
  createFakeSupabase,
  type FakeTable,
  type Row,
} from './testing/fake-supabase-client';

/**
 * Production wiring over two clients: bytes through the service-role `storageClient`, rows through the
 * caller's `dbClient`. The fakes make the split observable: a storage-only fake has no tables (any row
 * access through it throws) and a rows-only fake never signs anything.
 */
function wire(options: { rls?: (row: Row) => boolean } = {}) {
  const harness = createTestHarness();
  const files = createFakeFilesTable(harness.clock, (row) =>
    options.rls === undefined || options.rls(row)
      ? null
      : { message: 'new row violates row-level security policy for table "files"', code: '42501' },
  );
  const storageSide = createFakeSupabase({});
  const rowSide = createFakeSupabase({ files });
  const outbox: string[] = [];
  registerFilesRpcs(rowSide, files, outbox);
  const ids = new SequentialIdGenerator();
  const module = createSupabaseFiles({
    storageClient: storageSide.client,
    dbClient: rowSide.client,
    ids,
    clock: harness.clock,
  });
  const ctx = (
    actorId: UserId | null,
    organizationId: OrganizationId | null = null,
    permissions: readonly string[] | '*' = '*',
  ): ActorContext =>
    createActorContext({
      actorId,
      organizationId,
      permissions,
      clock: harness.clock,
      logger: harness.logger,
    });
  return { harness, files, storageSide, rowSide, outbox, ids, module, ctx };
}

/** Supabase checks the caller's `storage.objects` insert policy when it signs an upload URL. */
function pendingIntentPolicy(files: FakeTable) {
  return (bucket: string, path: string) =>
    files.rows.some((r) => r.bucket === bucket && r.path === path && r.status === 'pending')
      ? null
      : { message: 'new row violates row-level security policy', statusCode: '403' };
}

describe('createSupabaseFiles', () => {
  it('sends bytes through the storage client and rows through the caller client', async () => {
    const { files, storageSide, rowSide, outbox, module, ctx } = wire();
    const ownerA = ctx(WELL_KNOWN.ownerA, WELL_KNOWN.organizationA);
    expect(module.deps.storage).toBeInstanceOf(SupabaseFileStorage);
    expect(module.deps.repository).toBeInstanceOf(SupabaseFileRepository);

    const request = unwrapOrThrow(
      await module.requestUpload.execute(
        { purpose: 'invoice_pdf', contentType: 'application/pdf', sizeBytes: 300 },
        ownerA,
      ),
    );
    expect(request.uploadUrl).toContain('fake.supabase.co');
    expect(files.rows).toHaveLength(1);
    expect(files.rows[0]).toMatchObject({ status: 'pending', path: request.path });
    // The rows-side client never signs; the storage-side client has no tables to touch.
    expect(rowSide.storage.sequence).toBe(0);
    expect(storageSide.storage.sequence).toBe(1);

    storageSide.storage.put(request.bucket, request.path, {
      size: 280,
      contentType: 'application/pdf',
    });
    const ready = unwrapOrThrow(
      await module.finalizeUpload.execute({ fileId: request.fileId }, ownerA),
    );
    expect(ready).toMatchObject({ status: 'ready', sizeBytes: 280 });
    expect(outbox).toEqual(['FileUploaded']);

    const url = unwrapOrThrow(await module.getFileUrl.execute({ fileId: request.fileId }, ownerA));
    expect(url.visibility).toBe('private');
    expect(url.url).toContain('/object/sign/private-docs/');

    unwrapOrThrow(await module.deleteFile.execute({ fileId: request.fileId }, ownerA));
    expect(files.rows[0]).toMatchObject({ status: 'deleted', updated_by: WELL_KNOWN.ownerA });
  });

  it('writes the pending row before minting the upload URL, so the storage insert policy can pass', async () => {
    const { files, storageSide, module, ctx } = wire();
    // As a user-scoped storage client would see it: signing needs a pending intent for the path.
    storageSide.storage.signUploadGuard = pendingIntentPolicy(files);
    const result = await module.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 10 },
      ctx(WELL_KNOWN.ownerA, WELL_KNOWN.organizationA),
    );
    expect(result.ok).toBe(true);
    expect(files.rows[0]).toMatchObject({ status: 'pending', deleted_at: null });
  });

  it('mints nothing when Row Level Security refuses the intent', async () => {
    const { files, storageSide, module, ctx } = wire({
      rls: (row) => row.organization_id !== WELL_KNOWN.organizationB,
    });
    const refused = await module.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 10 },
      ctx(WELL_KNOWN.ownerB, WELL_KNOWN.organizationB),
    );
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
    expect(files.rows).toHaveLength(0);
    expect(storageSide.storage.sequence).toBe(0);
  });

  it('withdraws the intent when storage cannot mint the URL, releasing its quota', async () => {
    const { files, storageSide, module, ctx, harness } = wire();
    storageSide.storage.signUploadGuard = () => ({ message: 'Internal error', statusCode: '500' });
    const ownerA = ctx(WELL_KNOWN.ownerA, WELL_KNOWN.organizationA);
    const failed = await module.requestUpload.execute(
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 4000 },
      ownerA,
    );
    expect(!failed.ok && failed.error.code).toBe('FILE_STORAGE_FAILURE');
    expect(files.rows[0]).toMatchObject({ status: 'deleted' });
    const usage = unwrapOrThrow(await module.getStorageUsage.execute({}, ownerA));
    expect(usage.usedBytes).toBe(0);
    expect(harness.logger.records.some((r) => r.message === 'files.upload_intent_orphaned')).toBe(
      false,
    );
  });

  it('serves anonymous visitors public URLs without ever reading a files row', async () => {
    const { files, storageSide, outbox, module, ctx, ids } = wire();
    const ownerA = ctx(WELL_KNOWN.ownerA, WELL_KNOWN.organizationA);
    const upload = async (purpose: 'logo' | 'invoice_pdf', contentType: string) => {
      const request = unwrapOrThrow(
        await module.requestUpload.execute({ purpose, contentType, sizeBytes: 10 }, ownerA),
      );
      storageSide.storage.put(request.bucket, request.path, { size: 10, contentType });
      return unwrapOrThrow(await module.finalizeUpload.execute({ fileId: request.fileId }, ownerA));
    };
    const logo = await upload('logo', 'image/png');
    const invoice = await upload('invoice_pdf', 'application/pdf');

    // The anon key's client: no table privilege on files (no tables in this fake), RPCs only.
    const anonSide = createFakeSupabase({});
    registerFilesRpcs(anonSide, files, outbox);
    const visitorModule = createSupabaseFiles({
      storageClient: storageSide.client,
      dbClient: anonSide.client,
      ids,
    });
    const visitor = ctx(null, null, []);
    const url = unwrapOrThrow(
      await visitorModule.getFileUrl.execute(
        { fileId: logo.id, transform: { width: 64 } },
        visitor,
      ),
    );
    expect(url).toMatchObject({ visibility: 'public', expiresAt: null });
    expect(url.url).toContain(`/render/image/public/public-media/${logo.path}?width=64`);
    const privateFile = await visitorModule.getFileUrl.execute({ fileId: invoice.id }, visitor);
    expect(!privateFile.ok && privateFile.error.code).toBe('UNAUTHENTICATED');
  });

  it('accepts real supabase-js clients for both sides, exposing every member the adapters call', () => {
    const options = { auth: { persistSession: false, autoRefreshToken: false } };
    const storageClient = createClient('http://127.0.0.1:54321', 'service-role-key', options);
    const dbClient = createClient('http://127.0.0.1:54321', 'anon-key', options);
    const module = createSupabaseFiles({
      storageClient,
      dbClient,
      ids: new SequentialIdGenerator(),
    });
    expect(module.deps.storage).toBeInstanceOf(SupabaseFileStorage);
    expect(module.deps.repository).toBeInstanceOf(SupabaseFileRepository);

    // The narrowing in `asStorageClientLike` holds: a real bucket has every call the adapter makes.
    const bucket = asStorageClientLike(storageClient).storage.from('private-docs');
    for (const member of [
      'createSignedUploadUrl',
      'info',
      'createSignedUrl',
      'getPublicUrl',
      'remove',
      'copy',
    ] as const) {
      expect(typeof bucket[member]).toBe('function');
    }
    // ...and `asDbClientLike`: the chains the repository builds exist (nothing is sent until awaited).
    const db = asDbClientLike(dbClient);
    const table = db.from('files');
    for (const builder of [table.insert({}), table.update({}), table.delete(), table.select('*')]) {
      expect(typeof builder.then).toBe('function');
    }
    const chain = table
      .select('*')
      .eq('organization_id', 'o')
      .neq('status', 'deleted')
      .lte('created_at', '2026-04-01T00:00:00Z')
      .in('id', ['a'])
      .or('id.lt.b')
      .order('created_at', { ascending: false })
      .limit(1);
    expect(typeof chain.maybeSingle).toBe('function');
    expect(typeof chain.then).toBe('function');
    expect(typeof db.rpc('files_public_ref', { p_file_id: 'x' }).then).toBe('function');
    expect(
      module.deps.storage.getPublicUrl({ bucket: 'public-media', path: 'org/logo/a.png' }),
    ).toBe('http://127.0.0.1:54321/storage/v1/object/public/public-media/org/logo/a.png');
  });
});
