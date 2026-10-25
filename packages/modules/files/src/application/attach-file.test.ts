import { CommonErrors, err } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { AttachFileUseCase } from './attach-file';
import { createFilesTestBed, withRepositoryOverrides } from '../infrastructure/testing/test-bed';

describe('AttachFileUseCase', () => {
  it('re-points a file at an entity, bumps the version and records who did it', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    const member = bed.memberA();
    const result = await bed.files.attachFile.execute(
      { fileId: file.id, owner: { ownerType: 'product', ownerId: 'prod-42' } },
      member,
    );
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value).toMatchObject({ ownerType: 'product', ownerId: 'prod-42', version: 3 });
    expect(bed.files.repository.all()[0]).toMatchObject({
      createdBy: WELL_KNOWN.ownerA,
      updatedBy: member.actorId,
    });
    const invalid = await bed.files.attachFile.execute(
      { fileId: file.id, owner: { ownerType: 'Product', ownerId: 'x' } },
      bed.ownerA,
    );
    expect(!invalid.ok && invalid.error.code).toBe('FILE_INVALID_OWNER');
  });

  it('is guarded by write access and state', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    const owner = { ownerType: 'product', ownerId: 'p' };
    const other = await bed.files.attachFile.execute({ fileId: file.id, owner }, bed.ownerB);
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    const unknown = await bed.files.attachFile.execute(
      { fileId: '00000000-0000-4000-8000-0000000000ff', owner },
      bed.ownerA,
    );
    expect(!unknown.ok && unknown.error.code).toBe('FILE_NOT_FOUND');
    expect((await bed.files.deleteFile.execute({ fileId: file.id }, bed.ownerA)).ok).toBe(true);
    const deleted = await bed.files.attachFile.execute({ fileId: file.id, owner }, bed.ownerA);
    expect(!deleted.ok && deleted.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('reports a concurrent modification as a conflict', async () => {
    const bed = createFilesTestBed();
    const file = await bed.uploadReady(bed.ownerA);
    const useCase = new AttachFileUseCase({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        save: () => Promise.resolve(err(CommonErrors.Conflict())),
      }),
    });
    const result = await useCase.execute(
      { fileId: file.id, owner: { ownerType: 'product', ownerId: 'p' } },
      bed.ownerA,
    );
    expect(!result.ok && result.error.code).toBe('CONFLICT');
  });
});
