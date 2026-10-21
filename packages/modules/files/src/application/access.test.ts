import { unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { requireReadAccess, requireServiceOrAdmin, requireWriteAccess } from './access';
import { pendingFile } from '../infrastructure/__contracts__/file-repository.contract';
import { CUSTOMER_USER, createFilesTestBed } from '../infrastructure/testing/test-bed';

describe('access rules', () => {
  const bed = createFilesTestBed();

  it('reads: public ready files for anyone, otherwise owner, member or admin', () => {
    const orgFile = pendingFile();
    expect(requireReadAccess(bed.anonymous, orgFile).ok).toBe(false);
    expect(requireReadAccess(bed.ownerB, orgFile).ok).toBe(false);
    expect(requireReadAccess(bed.ownerA, orgFile).ok).toBe(true);
    expect(requireReadAccess(bed.platformAdmin, orgFile).ok).toBe(true);
    unwrapOrThrow(
      orgFile.finalize(
        { sizeBytes: 1 },
        {
          eventId: '00000000-0000-4000-8000-00000000e000',
          occurredAt: new Date(),
          actorId: null,
          correlationId: 'c',
        },
      ),
    );
    expect(requireReadAccess(bed.anonymous, orgFile).ok).toBe(true);
    const userFile = pendingFile({
      purpose: 'avatar',
      organizationId: null,
      ownerUserId: CUSTOMER_USER,
    });
    expect(requireReadAccess(bed.customer, userFile).ok).toBe(true);
    expect(requireReadAccess(bed.ownerA, userFile).ok).toBe(false);
  });

  it('writes: owner for user files, file.upload members for organization files, admins always', () => {
    const orgFile = pendingFile();
    expect(requireWriteAccess(bed.anonymous, orgFile).ok).toBe(false);
    expect(requireWriteAccess(bed.ownerB, orgFile).ok).toBe(false);
    expect(requireWriteAccess(bed.memberA({ permissions: [] }), orgFile).ok).toBe(false);
    expect(requireWriteAccess(bed.memberA(), orgFile).ok).toBe(true);
    expect(requireWriteAccess(bed.ownerA, orgFile).ok).toBe(true);
    expect(requireWriteAccess(bed.platformAdmin, orgFile).ok).toBe(true);
    const claim = pendingFile({
      purpose: 'claim_upload',
      organizationId: WELL_KNOWN.organizationA,
      ownerUserId: CUSTOMER_USER,
    });
    expect(requireWriteAccess(bed.customer, claim).ok).toBe(true);
    expect(requireWriteAccess(bed.ownerA, claim).ok).toBe(false);
    expect(requireWriteAccess(bed.platformAdmin, claim).ok).toBe(true);
  });

  it('worker use cases accept the service role or platform admins only', () => {
    expect(requireServiceOrAdmin(bed.service).ok).toBe(true);
    expect(requireServiceOrAdmin(bed.platformAdmin).ok).toBe(true);
    expect(requireServiceOrAdmin(bed.ownerA).ok).toBe(false);
    expect(requireServiceOrAdmin(bed.memberA()).ok).toBe(false);
    expect(requireServiceOrAdmin(bed.anonymous).ok).toBe(false);
  });
});
