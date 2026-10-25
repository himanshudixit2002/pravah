import { describe, expect, it } from 'vitest';
import {
  AttachFileInputSchema,
  FileDtoSchema,
  FileUrlDtoSchema,
  FinalizeUploadInputSchema,
  GetFileUrlInputSchema,
  ListFilesForOwnerInputSchema,
  MAX_FILE_NAME_LENGTH,
  PurgeDeletedFilesInputSchema,
  PurgeDeletedFilesOutputSchema,
  RequestUploadInputSchema,
  RequestUploadOutputSchema,
  StorageUsageDtoSchema,
} from './index';

const UUID = '00000000-0000-4000-8000-000000000001';

describe('contracts', () => {
  it('validates upload requests', () => {
    expect(
      RequestUploadInputSchema.safeParse({
        purpose: 'logo',
        contentType: ' image/png ',
        sizeBytes: 10,
      }).success,
    ).toBe(true);
    expect(
      RequestUploadInputSchema.parse({ purpose: 'logo', contentType: ' image/png ', sizeBytes: 10 })
        .contentType,
    ).toBe('image/png');
    for (const bad of [
      { purpose: 'nope', contentType: 'image/png', sizeBytes: 1 },
      { purpose: 'logo', contentType: 'x', sizeBytes: 1 },
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 0 },
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 51 * 1024 * 1024 },
      { purpose: 'logo', contentType: 'image/png', sizeBytes: 1, organizationId: 'not-a-uuid' },
      {
        purpose: 'logo',
        contentType: 'image/png',
        sizeBytes: 1,
        owner: { ownerType: 'Bad', ownerId: 'x' },
      },
    ]) {
      expect(RequestUploadInputSchema.safeParse(bad).success).toBe(false);
    }
    const named = RequestUploadInputSchema.parse({
      purpose: 'logo',
      contentType: 'image/png',
      sizeBytes: 10,
      fileName: '  Chai stall logo.png ',
    });
    expect(named.fileName).toBe('Chai stall logo.png');
    expect(
      RequestUploadInputSchema.safeParse({
        purpose: 'logo',
        contentType: 'image/png',
        sizeBytes: 10,
        fileName: 'a'.repeat(MAX_FILE_NAME_LENGTH),
      }).success,
    ).toBe(true);
    for (const fileName of [
      '',
      '   ',
      'a'.repeat(MAX_FILE_NAME_LENGTH + 1),
      'bad\nname.png',
      'tab\tname',
      'nul\u0000x',
      'c1\u0085x',
    ]) {
      expect(
        RequestUploadInputSchema.safeParse({
          purpose: 'logo',
          contentType: 'image/png',
          sizeBytes: 10,
          fileName,
        }).success,
      ).toBe(false);
    }
    expect(
      RequestUploadOutputSchema.safeParse({
        fileId: UUID,
        uploadUrl: 'https://x/y',
        token: 't',
        bucket: 'public-media',
        path: 'a/b.png',
        contentType: 'image/png',
        maxBytes: 1,
        expiresAt: '2026-04-01T09:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('validates commands', () => {
    expect(
      FinalizeUploadInputSchema.safeParse({ fileId: UUID, width: 1, height: 1, checksum: ' abc ' })
        .success,
    ).toBe(true);
    expect(FinalizeUploadInputSchema.safeParse({ fileId: UUID, width: 0 }).success).toBe(false);
    // An empty object is never a finished upload.
    expect(FinalizeUploadInputSchema.safeParse({ fileId: UUID, sizeBytes: 0 }).success).toBe(false);
    expect(FinalizeUploadInputSchema.safeParse({ fileId: UUID, sizeBytes: 1 }).success).toBe(true);
    expect(
      GetFileUrlInputSchema.safeParse({
        fileId: UUID,
        expiresInSeconds: 60,
        transform: { width: 10, resize: 'cover' },
      }).success,
    ).toBe(true);
    expect(
      GetFileUrlInputSchema.safeParse({ fileId: UUID, expiresInSeconds: 8 * 24 * 3600 }).success,
    ).toBe(false);
    expect(
      GetFileUrlInputSchema.safeParse({ fileId: UUID, transform: { quality: 10 } }).success,
    ).toBe(false);
    expect(
      AttachFileInputSchema.safeParse({
        fileId: UUID,
        owner: { ownerType: 'product', ownerId: 'p' },
      }).success,
    ).toBe(true);
    expect(
      AttachFileInputSchema.safeParse({
        fileId: UUID,
        owner: { ownerType: 'product', ownerId: '' },
      }).success,
    ).toBe(false);
    expect(
      ListFilesForOwnerInputSchema.safeParse({
        owner: { ownerType: 'product', ownerId: 'p' },
        limit: 10,
        cursor: 'c',
      }).success,
    ).toBe(true);
    expect(PurgeDeletedFilesInputSchema.safeParse({ graceSeconds: 0, limit: 500 }).success).toBe(
      true,
    );
    expect(PurgeDeletedFilesInputSchema.safeParse({ limit: 501 }).success).toBe(false);
    expect(
      PurgeDeletedFilesOutputSchema.safeParse({ purged: 1, expiredIntents: 2, failed: [UUID] })
        .success,
    ).toBe(true);
    expect(PurgeDeletedFilesOutputSchema.safeParse({ purged: 1, failed: [] }).success).toBe(false);
  });

  it('validates DTOs', () => {
    const dto = {
      id: UUID,
      organizationId: null,
      ownerUserId: UUID,
      bucket: 'public-media',
      path: 'users/x/avatar/a.png',
      contentType: 'image/png',
      fileName: null,
      sizeBytes: 10,
      width: null,
      height: null,
      visibility: 'public',
      purpose: 'avatar',
      status: 'ready',
      ownerType: 'user',
      ownerId: UUID,
      checksum: null,
      version: 2,
      createdAt: '2026-04-01T09:00:00.000Z',
      updatedAt: '2026-04-01T09:00:00.000Z',
      deletedAt: null,
    };
    expect(FileDtoSchema.safeParse(dto).success).toBe(true);
    expect(FileDtoSchema.safeParse({ ...dto, fileName: 'me.png' }).success).toBe(true);
    expect(FileDtoSchema.safeParse({ ...dto, status: 'gone' }).success).toBe(false);
    expect(
      FileUrlDtoSchema.safeParse({
        fileId: UUID,
        url: 'https://x/y',
        visibility: 'private',
        expiresAt: '2026-04-01T09:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      FileUrlDtoSchema.safeParse({
        fileId: UUID,
        url: 'nope',
        visibility: 'public',
        expiresAt: null,
      }).success,
    ).toBe(false);
    expect(
      StorageUsageDtoSchema.safeParse({
        organizationId: UUID,
        usedBytes: 1,
        limitBytes: null,
        remainingBytes: null,
      }).success,
    ).toBe(true);
  });
});
