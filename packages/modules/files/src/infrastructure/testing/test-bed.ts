import {
  SequentialIdGenerator,
  createActorContext,
  unwrapOrThrow,
  type ActorContext,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { WELL_KNOWN, createTestHarness, type TestHarness } from '@pravah/testing';
import { createInMemoryFiles, type InMemoryFiles } from '../factories';
import { type FilesConfig } from '../../application/deps';
import { type FileDto } from '../../contracts/file-dto';
import { type RequestUploadInput } from '../../contracts/request-upload';
import { type FileRepository, type FileStorage, type StorageQuotaPolicy } from '../../domain/ports';

export const CUSTOMER_USER = 'cccccccc-0000-4000-8000-00000000c001' as UserId;
export const ADMIN_USER = 'dddddddd-0000-4000-8000-00000000d001' as UserId;

export interface ContextOptions {
  readonly permissions?: readonly string[] | '*' | undefined;
  readonly organizationId?: OrganizationId | null | undefined;
}

/** Deterministic wiring for use-case tests: fixed clock, sequential ids, in-memory adapters, event bus. */
export interface FilesTestBed {
  readonly harness: TestHarness;
  readonly files: InMemoryFiles;
  readonly ids: SequentialIdGenerator;
  readonly ownerA: ActorContext;
  readonly ownerB: ActorContext;
  readonly customer: ActorContext;
  readonly anonymous: ActorContext;
  readonly service: ActorContext;
  readonly platformAdmin: ActorContext;
  memberA(options?: ContextOptions): ActorContext;
  /** Request + simulated client upload + finalize: a `ready` file in one call. */
  uploadReady(ctx: ActorContext, input?: Partial<RequestUploadInput>): Promise<FileDto>;
}

export interface TestBedOptions {
  readonly now?: string | undefined;
  readonly quota?: StorageQuotaPolicy | undefined;
  readonly config?: Partial<FilesConfig> | undefined;
}

export function createFilesTestBed(options: TestBedOptions = {}): FilesTestBed {
  const harness = createTestHarness(options.now === undefined ? {} : { now: options.now });
  const ids = new SequentialIdGenerator();
  const files = createInMemoryFiles({
    clock: harness.clock,
    ids,
    publisher: harness.bus,
    quota: options.quota,
    config: options.config,
  });
  const base = { clock: harness.clock, logger: harness.logger, correlationId: 'corr-test' };
  const context = (input: {
    organizationId?: OrganizationId | null;
    actorId: UserId | null;
    permissions?: readonly string[] | '*';
    isPlatformAdmin?: boolean;
  }): ActorContext =>
    createActorContext({
      ...base,
      organizationId: input.organizationId ?? null,
      actorId: input.actorId,
      permissions: input.permissions ?? [],
      isPlatformAdmin: input.isPlatformAdmin ?? false,
    });

  const ownerA = context({
    organizationId: WELL_KNOWN.organizationA,
    actorId: WELL_KNOWN.ownerA,
    permissions: '*',
  });
  const bed: FilesTestBed = {
    harness,
    files,
    ids,
    ownerA,
    ownerB: context({
      organizationId: WELL_KNOWN.organizationB,
      actorId: WELL_KNOWN.ownerB,
      permissions: '*',
    }),
    customer: context({ actorId: CUSTOMER_USER }),
    anonymous: context({ actorId: null }),
    service: context({ actorId: null, permissions: '*' }),
    platformAdmin: context({ actorId: ADMIN_USER, isPlatformAdmin: true }),
    memberA: (opts = {}) =>
      context({
        organizationId:
          opts.organizationId === undefined ? WELL_KNOWN.organizationA : opts.organizationId,
        actorId: 'aaaaaaaa-0000-4000-8000-0000000000a2' as UserId,
        permissions: opts.permissions ?? ['file.upload'],
      }),
    async uploadReady(ctx, input = {}) {
      const request = unwrapOrThrow(
        await files.requestUpload.execute(
          {
            purpose: 'product_image',
            contentType: 'image/png',
            sizeBytes: 1000,
            ...input,
          },
          ctx,
        ),
      );
      unwrapOrThrow(
        files.storage.upload(request.token, {
          sizeBytes: input.sizeBytes ?? 1000,
          contentType: request.contentType,
        }),
      );
      return unwrapOrThrow(
        await files.finalizeUpload.execute({ fileId: request.fileId, width: 64, height: 32 }, ctx),
      );
    },
  };
  return bed;
}

/** A storage port that delegates to `base` except for the overridden members (failure injection). */
export function withStorageOverrides(
  base: FileStorage,
  overrides: Partial<FileStorage>,
): FileStorage {
  return {
    createUploadUrl: (bucket, path, contentType, maxBytes) =>
      base.createUploadUrl(bucket, path, contentType, maxBytes),
    finalizeUpload: (ref) => base.finalizeUpload(ref),
    getSignedUrl: (ref, expiresInSeconds, transform) =>
      base.getSignedUrl(ref, expiresInSeconds, transform),
    getPublicUrl: (ref, transform) => base.getPublicUrl(ref, transform),
    delete: (ref) => base.delete(ref),
    copy: (from, to) => base.copy(from, to),
    ...overrides,
  };
}

/** A repository port that delegates to `base` except for the overridden members (failure injection). */
export function withRepositoryOverrides(
  base: FileRepository,
  overrides: Partial<FileRepository>,
): FileRepository {
  return {
    insert: (file) => base.insert(file),
    findById: (id) => base.findById(id),
    findPublicRef: (id) => base.findPublicRef(id),
    finalize: (file) => base.finalize(file),
    save: (file) => base.save(file),
    listForOwner: (query) => base.listForOwner(query),
    quotaUsed: (organizationId) => base.quotaUsed(organizationId),
    listDeletedBefore: (cutoff, limit) => base.listDeletedBefore(cutoff, limit),
    listPendingBefore: (cutoff, limit) => base.listPendingBefore(cutoff, limit),
    remove: (ids) => base.remove(ids),
    ...overrides,
  };
}
