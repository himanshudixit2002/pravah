import { asId, unwrapOrThrow, type UserId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { StoredFile, validateOwnerRef, type CreateFileInput } from './file';
import { type FileId } from './types';
import { validateUpload } from './upload-policy';

const ID = asId<'FileId'>('00000000-0000-4000-8000-000000000001') as FileId;
const NOW = new Date('2026-04-01T09:00:00.000Z');
const META = {
  eventId: '00000000-0000-4000-8000-00000000e001',
  occurredAt: new Date('2026-04-01T09:05:00.000Z'),
  actorId: WELL_KNOWN.ownerA,
  correlationId: 'corr-1',
};

function input(overrides: Partial<CreateFileInput> = {}): CreateFileInput {
  return {
    id: ID,
    spec: unwrapOrThrow(
      validateUpload({ purpose: 'product_image', contentType: 'image/png', sizeBytes: 500 }),
    ),
    path: `${WELL_KNOWN.organizationA}/product_image/${ID}.png`,
    organizationId: WELL_KNOWN.organizationA,
    ownerUserId: null,
    declaredSizeBytes: 500,
    actorId: WELL_KNOWN.ownerA,
    now: NOW,
    ...overrides,
  };
}

describe('StoredFile', () => {
  it('creates a pending organization file owned by the organization by default', () => {
    const file = unwrapOrThrow(StoredFile.create(input()));
    expect(file.snapshot()).toMatchObject({
      id: ID,
      status: 'pending',
      bucket: 'public-media',
      visibility: 'public',
      purpose: 'product_image',
      ownerType: 'organization',
      ownerId: WELL_KNOWN.organizationA,
      ownerUserId: null,
      sizeBytes: 500,
      fileName: null,
      version: 1,
      createdBy: WELL_KNOWN.ownerA,
      updatedBy: WELL_KNOWN.ownerA,
      deletedAt: null,
    });
    expect(file.isImage).toBe(true);
    const named = unwrapOrThrow(StoredFile.create(input({ fileName: 'chai.png' })));
    expect(named.snapshot().fileName).toBe('chai.png');
    expect(file.isReady).toBe(false);
    expect(file.isPubliclyReadable).toBe(false);
    expect(file.ref).toEqual({ bucket: 'public-media', path: input().path });
    expect(file.belongsTo(WELL_KNOWN.organizationA)).toBe(true);
    expect(file.belongsTo(WELL_KNOWN.organizationB)).toBe(false);
    expect(file.belongsTo(null)).toBe(false);
    expect(file.isOwnedBy(WELL_KNOWN.ownerA)).toBe(false);
    expect(file.pullEvents()).toEqual([]);
  });

  it('creates a user file owned by the user and ignores the organization owner default', () => {
    const spec = unwrapOrThrow(
      validateUpload({ purpose: 'avatar', contentType: 'image/jpeg', sizeBytes: 10 }),
    );
    const file = unwrapOrThrow(
      StoredFile.create(input({ spec, organizationId: null, ownerUserId: WELL_KNOWN.ownerA })),
    );
    expect(file.snapshot()).toMatchObject({
      ownerType: 'user',
      ownerId: WELL_KNOWN.ownerA,
      ownerUserId: WELL_KNOWN.ownerA,
      organizationId: null,
    });
    expect(file.isOwnedBy(WELL_KNOWN.ownerA)).toBe(true);
    expect(file.isOwnedBy(null)).toBe(false);
    const claim = unwrapOrThrow(
      StoredFile.create(
        input({
          spec: unwrapOrThrow(
            validateUpload({
              purpose: 'claim_upload',
              contentType: 'application/pdf',
              sizeBytes: 10,
            }),
          ),
          organizationId: WELL_KNOWN.organizationA,
          ownerUserId: WELL_KNOWN.ownerB,
        }),
      ),
    );
    expect(claim.snapshot()).toMatchObject({
      organizationId: WELL_KNOWN.organizationA,
      ownerUserId: WELL_KNOWN.ownerB,
      bucket: 'private-docs',
    });
  });

  it('refuses ownership gaps and bad explicit owners', () => {
    const noOrg = StoredFile.create(input({ organizationId: null }));
    expect(!noOrg.ok && noOrg.error.code).toBe('VALIDATION_FAILED');
    const avatar = unwrapOrThrow(
      validateUpload({ purpose: 'avatar', contentType: 'image/png', sizeBytes: 1 }),
    );
    const noUser = StoredFile.create(input({ spec: avatar, ownerUserId: null }));
    expect(!noUser.ok && noUser.error.code).toBe('VALIDATION_FAILED');
    const badOwner = StoredFile.create(input({ owner: { ownerType: 'Product', ownerId: 'x' } }));
    expect(!badOwner.ok && badOwner.error.code).toBe('FILE_INVALID_OWNER');
    const explicit = unwrapOrThrow(
      StoredFile.create(input({ owner: { ownerType: 'product', ownerId: '  p-1 ' } })),
    );
    expect(explicit.snapshot()).toMatchObject({ ownerType: 'product', ownerId: 'p-1' });
  });

  it('validates owner refs', () => {
    expect(validateOwnerRef({ ownerType: 'invoice_line', ownerId: 'abc' }).ok).toBe(true);
    for (const bad of [
      { ownerType: 'x', ownerId: 'a' },
      { ownerType: '1abc', ownerId: 'a' },
      { ownerType: 'product', ownerId: '   ' },
      { ownerType: 'product', ownerId: 'a'.repeat(129) },
      { ownerType: 'a'.repeat(41), ownerId: 'a' },
    ]) {
      const result = validateOwnerRef(bad);
      expect(!result.ok && result.error.code).toBe('FILE_INVALID_OWNER');
    }
  });

  it('finalizes once, records dimensions for images and raises FileUploaded', () => {
    const file = unwrapOrThrow(StoredFile.create(input()));
    unwrapOrThrow(file.finalize({ sizeBytes: 480, width: 100, height: 50, checksum: 'abc' }, META));
    expect(file.snapshot()).toMatchObject({
      status: 'ready',
      sizeBytes: 480,
      width: 100,
      height: 50,
      checksum: 'abc',
      updatedAt: META.occurredAt,
      updatedBy: META.actorId,
    });
    expect(file.isReady).toBe(true);
    expect(file.isPubliclyReadable).toBe(true);
    const events = file.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      id: META.eventId,
      name: 'FileUploaded',
      version: 1,
      occurredAt: '2026-04-01T09:05:00.000Z',
      organizationId: WELL_KNOWN.organizationA,
      actorId: WELL_KNOWN.ownerA,
      correlationId: 'corr-1',
      payload: {
        organizationId: WELL_KNOWN.organizationA,
        fileId: ID,
        ownerType: 'organization',
        ownerId: WELL_KNOWN.organizationA,
        contentType: 'image/png',
        sizeBytes: 480,
        visibility: 'public',
      },
    });
    expect(file.pullEvents()).toEqual([]);
    const again = file.finalize({ sizeBytes: 1 }, META);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('ignores dimensions for non-images and rejects bad sizes', () => {
    const spec = unwrapOrThrow(
      validateUpload({ purpose: 'invoice_pdf', contentType: 'application/pdf', sizeBytes: 10 }),
    );
    const pdf = unwrapOrThrow(StoredFile.create(input({ spec, path: 'a/b/c.pdf' })));
    expect(pdf.isImage).toBe(false);
    unwrapOrThrow(pdf.finalize({ sizeBytes: 9, width: 10, height: 10 }, META));
    expect(pdf.snapshot()).toMatchObject({ width: null, height: null, checksum: null });
    const image = unwrapOrThrow(StoredFile.create(input()));
    unwrapOrThrow(image.finalize({ sizeBytes: 7, width: -1, height: 0.5 }, META));
    expect(image.snapshot()).toMatchObject({ width: null, height: null, sizeBytes: 7 });
    for (const sizeBytes of [-1, 0, 1.5]) {
      const bad = unwrapOrThrow(StoredFile.create(input()));
      const result = bad.finalize({ sizeBytes }, META);
      expect(!result.ok && result.error.code).toBe('VALIDATION_FAILED');
      if (!result.ok)
        expect(result.error.details).toEqual({ field: 'sizeBytes', value: sizeBytes });
      expect(bad.status).toBe('pending');
      expect(bad.pullEvents()).toEqual([]);
    }
  });

  it('attaches to an owner and soft-deletes, both guarded by state and recording the actor', () => {
    const file = unwrapOrThrow(StoredFile.create(input()));
    const later = new Date('2026-04-02T00:00:00.000Z');
    unwrapOrThrow(
      file.attachTo({ ownerType: 'product', ownerId: 'p-9' }, later, WELL_KNOWN.ownerB),
    );
    expect(file.snapshot()).toMatchObject({
      ownerType: 'product',
      ownerId: 'p-9',
      updatedAt: later,
      updatedBy: WELL_KNOWN.ownerB,
    });
    // A worker without a user leaves the last known actor in place.
    unwrapOrThrow(file.attachTo({ ownerType: 'product', ownerId: 'p-10' }, later, null));
    expect(file.snapshot().updatedBy).toBe(WELL_KNOWN.ownerB);
    const bad = file.attachTo({ ownerType: 'BAD', ownerId: 'p' }, later);
    expect(!bad.ok && bad.error.code).toBe('FILE_INVALID_OWNER');
    unwrapOrThrow(file.markDeleted(later, WELL_KNOWN.ownerA));
    expect(file.snapshot()).toMatchObject({
      status: 'deleted',
      deletedAt: later,
      updatedBy: WELL_KNOWN.ownerA,
    });
    expect(file.isPubliclyReadable).toBe(false);
    const attachDeleted = file.attachTo({ ownerType: 'product', ownerId: 'p' }, later);
    expect(!attachDeleted.ok && attachDeleted.error.code).toBe('INVALID_STATE_TRANSITION');
    const deleteAgain = file.markDeleted(later);
    expect(!deleteAgain.ok && deleteAgain.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('rehydrates a snapshot without sharing state', () => {
    const file = unwrapOrThrow(StoredFile.create(input()));
    const copy = StoredFile.rehydrate(file.snapshot());
    unwrapOrThrow(copy.markDeleted(NOW));
    expect(file.status).toBe('pending');
    expect(copy.status).toBe('deleted');
    expect(copy.id).toBe(ID);
    expect(copy.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(copy.ownerUserId).toBeNull();
    expect(copy.visibility).toBe('public');
    expect(copy.purpose).toBe('product_image');
    expect(copy.version).toBe(1);
    const user = 'aaaaaaaa-0000-4000-8000-000000000009' as UserId;
    expect(copy.isOwnedBy(user)).toBe(false);
  });
});
