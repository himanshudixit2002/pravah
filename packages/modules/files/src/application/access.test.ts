import { unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import {
  isServiceContext,
  requireReadAccess,
  requireServiceRole,
  requireWriteAccess,
} from './access';
import { pendingFile } from '../infrastructure/__contracts__/file-repository.contract';
import { CUSTOMER_USER, createFilesTestBed } from '../infrastructure/testing/test-bed';

describe('access rules', () => {
  const bed = createFilesTestBed();

  it('reads rows: owner, member or admin only, whatever the visibility (mirrors RLS)', () => {
    const orgFile = pendingFile();
    expect(requireReadAccess(bed.anonymous, orgFile).ok).toBe(false);
    expect(requireReadAccess(bed.ownerB, orgFile).ok).toBe(false);
    expect(requireReadAccess(bed.ownerA, orgFile).ok).toBe(true);
    expect(requireReadAccess(bed.memberA({ permissions: [] }), orgFile).ok).toBe(true);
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
    // Public and ready: the bytes are public, the row (tenant, uploader, checksum) is not.
    expect(orgFile.isPubliclyReadable).toBe(true);
    const anonymous = requireReadAccess(bed.anonymous, orgFile);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const stranger = requireReadAccess(bed.ownerB, orgFile);
    expect(!stranger.ok && stranger.error.code).toBe('FORBIDDEN');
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

  it('worker use cases accept the service role only: no user, every permission', () => {
    expect(isServiceContext(bed.service)).toBe(true);
    expect(requireServiceRole(bed.service).ok).toBe(true);
    // Owners hold '*' too, but always as a signed-in user.
    expect(isServiceContext(bed.ownerA)).toBe(false);
    for (const ctx of [bed.ownerA, bed.memberA(), bed.platformAdmin, bed.customer]) {
      const result = requireServiceRole(ctx);
      expect(!result.ok && result.error.code).toBe('FORBIDDEN');
    }
    const anonymous = requireServiceRole(bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
  });
});
