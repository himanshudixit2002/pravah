import { CommonErrors, err } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { GetStorageUsageQuery } from './queries/get-storage-usage';
import { createStorageQuotaPolicy } from '../domain/quota';
import { createFilesTestBed, withRepositoryOverrides } from '../infrastructure/testing/test-bed';

describe('GetFileQuery', () => {
  it('returns the DTO to anyone who may read the row, which public visibility does not widen', async () => {
    const bed = createFilesTestBed();
    const logo = await bed.uploadReady(bed.ownerA, { purpose: 'logo' });
    expect((await bed.files.getFile.execute({ fileId: logo.id }, bed.ownerA)).ok).toBe(true);
    // The logo's bytes are public; its row (tenant, uploader, checksum) is not.
    const asAnon = await bed.files.getFile.execute({ fileId: logo.id }, bed.anonymous);
    expect(!asAnon.ok && asAnon.error.code).toBe('UNAUTHENTICATED');
    const asStranger = await bed.files.getFile.execute({ fileId: logo.id }, bed.ownerB);
    expect(!asStranger.ok && asStranger.error.code).toBe('FORBIDDEN');
    const asCustomer = await bed.files.getFile.execute({ fileId: logo.id }, bed.customer);
    expect(!asCustomer.ok && asCustomer.error.code).toBe('FORBIDDEN');
    const pdf = await bed.uploadReady(bed.ownerA, {
      purpose: 'invoice_pdf',
      contentType: 'application/pdf',
    });
    const anon = await bed.files.getFile.execute({ fileId: pdf.id }, bed.anonymous);
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const other = await bed.files.getFile.execute({ fileId: pdf.id }, bed.ownerB);
    expect(!other.ok && other.error.code).toBe('FORBIDDEN');
    expect(
      (await bed.files.getFile.execute({ fileId: pdf.id }, bed.memberA({ permissions: [] }))).ok,
    ).toBe(true);
    const missing = await bed.files.getFile.execute(
      { fileId: '00000000-0000-4000-8000-0000000000ff' },
      bed.ownerA,
    );
    expect(!missing.ok && missing.error.code).toBe('FILE_NOT_FOUND');
    expect(pdf).toMatchObject({
      organizationId: WELL_KNOWN.organizationA,
      status: 'ready',
      deletedAt: null,
    });
  });
});

describe('GetStorageUsageQuery', () => {
  it('reports used, limit and remaining bytes for the session organization', async () => {
    const bed = createFilesTestBed({ quota: createStorageQuotaPolicy({ defaultBytes: 5000 }) });
    await bed.uploadReady(bed.ownerA, { sizeBytes: 1200 });
    await bed.uploadReady(bed.customer, { purpose: 'avatar', sizeBytes: 900 });
    const usage = await bed.files.getStorageUsage.execute({}, bed.ownerA);
    expect(usage.ok && usage.value).toEqual({
      organizationId: WELL_KNOWN.organizationA,
      usedBytes: 1200,
      limitBytes: 5000,
      remainingBytes: 3800,
    });
    const empty = await bed.files.getStorageUsage.execute({}, bed.ownerB);
    expect(empty.ok && empty.value.usedBytes).toBe(0);
    const unlimited = createFilesTestBed({
      quota: createStorageQuotaPolicy({ resolve: () => Promise.resolve(null) }),
    });
    const noLimit = await unlimited.files.getStorageUsage.execute({}, unlimited.ownerA);
    expect(noLimit.ok && noLimit.value).toMatchObject({ limitBytes: null, remainingBytes: null });
    const over = createFilesTestBed({ quota: createStorageQuotaPolicy({ defaultBytes: 10 }) });
    await over.uploadReady(over.ownerA, { sizeBytes: 10 });
    const clamped = await over.files.getStorageUsage.execute({}, over.ownerA);
    expect(clamped.ok && clamped.value.remainingBytes).toBe(0);
    const anonymous = await bed.files.getStorageUsage.execute({}, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const customer = await bed.files.getStorageUsage.execute({}, bed.customer);
    expect(!customer.ok && customer.error.code).toBe('FORBIDDEN');
  });

  it('propagates repository failures', async () => {
    const bed = createFilesTestBed();
    const query = new GetStorageUsageQuery({
      ...bed.files.deps,
      repository: withRepositoryOverrides(bed.files.repository, {
        quotaUsed: () => Promise.resolve(err(CommonErrors.Unexpected())),
      }),
    });
    const result = await query.execute({}, bed.ownerA);
    expect(!result.ok && result.error.code).toBe('UNEXPECTED');
  });
});
