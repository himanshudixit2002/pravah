import { unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { pendingFile } from './__contracts__/file-repository.contract';
import {
  FileRowSchema,
  fileToInsertRow,
  fileToUpdateRow,
  parseFileRow,
  parseFileRows,
  parsePublicFileRef,
  parseRawFileRows,
  rowToFile,
} from './rows';

const row = {
  id: '00000000-0000-4000-8000-000000000001',
  organization_id: WELL_KNOWN.organizationA,
  owner_user_id: null,
  bucket: 'public-media',
  path: 'a/b/c.png',
  content_type: 'image/png',
  file_name: 'Logo final.png',
  size_bytes: '1234',
  width: 10,
  height: null,
  visibility: 'public',
  purpose: 'logo',
  status: 'ready',
  owner_type: 'organization',
  owner_id: WELL_KNOWN.organizationA,
  checksum: null,
  version: 3,
  created_at: '2026-04-01T09:00:00.123456+00:00',
  updated_at: '2026-04-01T09:30:00+00:00',
  created_by: WELL_KNOWN.ownerA,
  updated_by: WELL_KNOWN.ownerB,
  deleted_at: null,
  extra_column: 'ignored',
};

describe('rows', () => {
  it('parses PostgREST rows, coercing bigint strings and timestamps', () => {
    const parsed = FileRowSchema.parse(row);
    expect(parsed.size_bytes).toBe(1234);
    const file = rowToFile(parsed);
    expect(file.snapshot()).toMatchObject({
      id: row.id,
      organizationId: WELL_KNOWN.organizationA,
      ownerUserId: null,
      sizeBytes: 1234,
      width: 10,
      height: null,
      version: 3,
      fileName: 'Logo final.png',
      createdBy: WELL_KNOWN.ownerA,
      updatedBy: WELL_KNOWN.ownerB,
      deletedAt: null,
    });
    expect(file.snapshot().createdAt.toISOString()).toBe('2026-04-01T09:00:00.123Z');
    expect(file.snapshot().updatedAt.toISOString()).toBe('2026-04-01T09:30:00.000Z');
    const deleted = unwrapOrThrow(
      parseFileRow({
        ...row,
        status: 'deleted',
        deleted_at: '2026-05-01T00:00:00Z',
        created_by: null,
        updated_by: null,
        file_name: null,
      }),
    );
    expect(deleted.snapshot().deletedAt?.toISOString()).toBe('2026-05-01T00:00:00.000Z');
    expect(deleted.snapshot()).toMatchObject({ createdBy: null, updatedBy: null, fileName: null });
  });

  it('reports malformed rows as Unexpected with the issues', () => {
    const bad = parseFileRow({ ...row, bucket: 'other', size_bytes: -1 });
    expect(!bad.ok && bad.error.code).toBe('UNEXPECTED');
    if (!bad.ok)
      expect(bad.error.details.issues).toEqual(
        expect.arrayContaining([expect.stringContaining('bucket')]),
      );
    const list = parseFileRows([row, { ...row, id: 'nope' }]);
    expect(list.ok).toBe(false);
    const notArray = parseFileRows({});
    expect(!notArray.ok && notArray.error.code).toBe('UNEXPECTED');
    const good = parseFileRows([row]);
    expect(good.ok && good.value).toHaveLength(1);
    // Timestamps must be real ISO 8601 instants; keyset cursors are built from them.
    for (const created_at of ['yesterday', '2026-04-01 09:00:00+00', '']) {
      const badTime = parseFileRow({ ...row, created_at });
      expect(!badTime.ok && badTime.error.code).toBe('UNEXPECTED');
    }
    const raw = parseRawFileRows([row]);
    expect(raw.ok && raw.value[0]?.created_at).toBe('2026-04-01T09:00:00.123456+00:00');
    expect(parseRawFileRows([{ ...row, id: 'nope' }]).ok).toBe(false);
  });

  it('parses the public lookup into public fields only', () => {
    expect(parsePublicFileRef(null)).toEqual({ ok: true, value: null });
    expect(parsePublicFileRef(undefined)).toEqual({ ok: true, value: null });
    const parsed = parsePublicFileRef({
      id: row.id,
      bucket: 'public-media',
      path: 'a/b/c.png',
      content_type: 'image/png',
      width: 10,
      height: null,
      organization_id: WELL_KNOWN.organizationA,
    });
    expect(parsed).toEqual({
      ok: true,
      value: {
        id: row.id,
        ref: { bucket: 'public-media', path: 'a/b/c.png' },
        contentType: 'image/png',
        width: 10,
        height: null,
      },
    });
    const bad = parsePublicFileRef({ id: row.id, bucket: 'public-media' });
    expect(!bad.ok && bad.error.code).toBe('UNEXPECTED');
  });

  it('maps files to insert and update rows', () => {
    const file = pendingFile({ owner: { ownerType: 'product', ownerId: 'p' } });
    expect(fileToInsertRow(file)).toEqual({
      id: file.id,
      organization_id: WELL_KNOWN.organizationA,
      owner_user_id: null,
      bucket: 'public-media',
      path: file.snapshot().path,
      content_type: 'image/png',
      size_bytes: 100,
      width: null,
      height: null,
      visibility: 'public',
      purpose: 'product_image',
      status: 'pending',
      owner_type: 'product',
      owner_id: 'p',
      checksum: null,
      file_name: null,
      created_by: WELL_KNOWN.ownerA,
      updated_by: WELL_KNOWN.ownerA,
    });
    const named = pendingFile({ fileName: 'Menu.png' });
    expect(fileToInsertRow(named).file_name).toBe('Menu.png');
    unwrapOrThrow(file.markDeleted(new Date('2026-04-02T00:00:00.000Z'), WELL_KNOWN.ownerB));
    // `updated_by` travels with every save: the database only fills it when it is left null.
    expect(fileToUpdateRow(file)).toEqual({
      status: 'deleted',
      owner_type: 'product',
      owner_id: 'p',
      deleted_at: '2026-04-02T00:00:00.000Z',
      updated_by: WELL_KNOWN.ownerB,
    });
  });
});
