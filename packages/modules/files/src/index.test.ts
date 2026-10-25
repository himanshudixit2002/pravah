import {
  SequentialIdGenerator,
  FixedClock,
  createActorContext,
  noopLogger,
  unwrapOrThrow,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  FileErrors,
  ImageUrlBuilder,
  MODULE_NAME,
  NoopMetadataStripper,
  createFilesModule,
  createInMemoryFiles,
  createSupabaseFiles,
  DEFAULT_FILES_CONFIG,
} from './index';
import { createFakeSupabase } from './infrastructure/testing/fake-supabase-client';

describe('files module', () => {
  it('exposes its name and factories', () => {
    expect(MODULE_NAME).toBe('files');
    expect(FileErrors.NotFound.code).toBe('FILE_NOT_FOUND');
    expect(
      new ImageUrlBuilder({ projectUrl: 'https://x' }).publicUrl({
        bucket: 'public-media',
        path: 'a.png',
      }),
    ).toContain('/object/public/public-media/a.png');
  });

  it('runs the whole upload journey through the public API with in-memory adapters', async () => {
    const harness = createTestHarness();
    const files = createInMemoryFiles({
      clock: harness.clock,
      ids: new SequentialIdGenerator(),
      publisher: harness.bus,
    });
    const ctx = createActorContext({
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      permissions: '*',
      clock: harness.clock,
      logger: harness.logger,
    });
    const request = unwrapOrThrow(
      await files.requestUpload.execute(
        { purpose: 'logo', contentType: 'image/png', sizeBytes: 10 },
        ctx,
      ),
    );
    unwrapOrThrow(files.storage.upload(request.token, { bytes: new Uint8Array(10) }));
    const ready = unwrapOrThrow(
      await files.finalizeUpload.execute({ fileId: request.fileId, width: 2, height: 2 }, ctx),
    );
    expect(ready.status).toBe('ready');
    const url = unwrapOrThrow(
      await files.getFileUrl.execute({ fileId: ready.id, transform: { width: 64 } }, ctx),
    );
    expect(url.url).toContain('width=64');
    const attached = unwrapOrThrow(
      await files.attachFile.execute(
        {
          fileId: ready.id,
          owner: { ownerType: 'organization_logo', ownerId: WELL_KNOWN.organizationA },
        },
        ctx,
      ),
    );
    const listed = unwrapOrThrow(
      await files.listFilesForOwner.execute(
        { owner: { ownerType: 'organization_logo', ownerId: WELL_KNOWN.organizationA } },
        ctx,
      ),
    );
    expect(listed.items.map((f) => f.id)).toEqual([attached.id]);
    const usage = unwrapOrThrow(await files.getStorageUsage.execute({}, ctx));
    expect(usage.usedBytes).toBe(10);
    unwrapOrThrow(await files.deleteFile.execute({ fileId: ready.id }, ctx));
    const stripped = await files.metadataStripper.strip(new Uint8Array([1]), 'image/png');
    expect(stripped.ok && stripped.value).toEqual(new Uint8Array([1]));
    expect(harness.bus.ofName('FileUploaded')).toHaveLength(1);
    expect(files.deps.config).toEqual(DEFAULT_FILES_CONFIG);
    expect(files.clock).toBe(harness.clock);
  });

  it('composes over a supabase client and accepts overrides', () => {
    const fake = createFakeSupabase({});
    const module = createSupabaseFiles({
      storageClient: fake.client,
      dbClient: fake.client,
      ids: new SequentialIdGenerator(),
      clock: new FixedClock(),
      config: { purgeGraceSeconds: 1 },
    });
    expect(module.deps.config.purgeGraceSeconds).toBe(1);
    expect(module.deps.config.defaultSignedUrlTtlSeconds).toBe(
      DEFAULT_FILES_CONFIG.defaultSignedUrlTtlSeconds,
    );
    const stripper = new NoopMetadataStripper();
    const custom = createFilesModule({ ...module.deps, metadataStripper: stripper });
    expect(custom.metadataStripper).toBe(stripper);
    const defaults = createInMemoryFiles();
    expect(defaults.metadataStripper).toBeInstanceOf(NoopMetadataStripper);
    expect(typeof defaults.clock.now().getTime()).toBe('number');
    void noopLogger;
  });
});
