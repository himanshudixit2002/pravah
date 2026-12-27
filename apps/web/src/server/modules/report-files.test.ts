// @vitest-environment node
import {
  CommonErrors,
  asId,
  createActorContext,
  err,
  noopLogger,
  ok,
  systemClock,
  type AsyncResult,
} from '@pravah/kernel';
import { type RequestUploadOutput } from '@pravah/files';
import { type ReportFile } from '@pravah/reporting';
import { describe, expect, it, vi } from 'vitest';
import {
  FilesReportFileStore,
  mediaTypeOf,
  workerOnlyReportDelivery,
  type FilesReportFileStoreDeps,
} from './report-files';

const FILE: ReportFile = {
  organizationId: asId<'OrganizationId'>('0b6e4f0e-8d55-4a1d-9a8e-6f1c2a3b4c5d'),
  reportId: 'sales-by-day',
  fileName: 'sales-by-day-2026-10-26.csv',
  contentType: 'text/csv; charset=utf-8',
  content: 'day,net\n2026-10-26,₹1\n',
};

const UPLOAD: RequestUploadOutput = {
  fileId: '7a1c9d64-3f0b-4e5a-8c2d-1b2a3c4d5e6f',
  uploadUrl: 'http://127.0.0.1:54321/storage/v1/object/upload/sign/private/x',
  token: 'tok',
  bucket: 'private-docs',
  path: 'org/export/7a1c.csv',
  contentType: 'text/csv',
  maxBytes: 10_000_000,
  expiresAt: '2026-10-26T12:00:00.000Z',
};

interface HarnessOptions {
  readonly upload?: Awaited<AsyncResult<RequestUploadOutput>>;
  readonly storageError?: { message: string };
  readonly member?: boolean;
}

function harness({ upload = ok(UPLOAD), storageError, member = true }: HarnessOptions = {}) {
  const ctx = createActorContext({ clock: systemClock, logger: noopLogger });
  const requestUpload = vi.fn(async (): AsyncResult<RequestUploadOutput> => upload);
  const finalizeUpload = vi.fn(async (): AsyncResult<unknown> => ok(null));
  const uploadToSignedUrl = vi.fn(async () => ({ error: storageError ?? null }));
  const from = vi.fn(() => ({ uploadToSignedUrl }));
  const deps: FilesReportFileStoreDeps = {
    files: {
      requestUpload: { execute: requestUpload },
      finalizeUpload: { execute: finalizeUpload },
    },
    storage: { storage: { from } },
    contextFor: async () => (member ? ctx : null),
  };
  return { deps, ctx, requestUpload, finalizeUpload, from, uploadToSignedUrl };
}

describe('report files', () => {
  it('strips media type parameters', () => {
    expect(mediaTypeOf('text/csv; charset=utf-8')).toBe('text/csv');
    expect(mediaTypeOf('Application/PDF')).toBe('application/pdf');
  });

  it('stores an export as the member: request, upload to the signed URL, finalize', async () => {
    const h = harness();
    const saved = await new FilesReportFileStore(h.deps).save(FILE);
    expect(saved).toEqual(ok('7a1c9d64-3f0b-4e5a-8c2d-1b2a3c4d5e6f'));
    const bytes = new TextEncoder().encode(FILE.content).byteLength;
    expect(h.requestUpload).toHaveBeenCalledWith(
      { purpose: 'export', contentType: 'text/csv', sizeBytes: bytes, fileName: FILE.fileName },
      h.ctx,
    );
    expect(h.from).toHaveBeenCalledWith('private-docs');
    expect(h.uploadToSignedUrl).toHaveBeenCalledWith(
      'org/export/7a1c.csv',
      'tok',
      expect.any(Uint8Array),
      { contentType: 'text/csv' },
    );
    expect(h.finalizeUpload).toHaveBeenCalledWith(
      { fileId: '7a1c9d64-3f0b-4e5a-8c2d-1b2a3c4d5e6f', sizeBytes: bytes },
      h.ctx,
    );
  });

  it('refuses non-members and passes the files module errors through', async () => {
    const outsider = harness({ member: false });
    const refused = await new FilesReportFileStore(outsider.deps).save(FILE);
    expect(refused.ok ? null : refused.error.code).toBe('FORBIDDEN');
    expect(outsider.requestUpload).not.toHaveBeenCalled();

    const quota = harness({ upload: err(CommonErrors.LimitExceeded({ limit: 'storage' })) });
    const full = await new FilesReportFileStore(quota.deps).save(FILE);
    expect(full.ok ? null : full.error.code).toBe('LIMIT_EXCEEDED');

    const broken = harness({ storageError: { message: 'bucket gone' } });
    const failed = await new FilesReportFileStore(broken.deps).save(FILE);
    expect(failed.ok ? null : failed.error.code).toBe('UNEXPECTED');
    expect(broken.finalizeUpload).not.toHaveBeenCalled();
  });

  it('leaves scheduled delivery to the worker', async () => {
    const delivered = await workerOnlyReportDelivery.deliver({
      templateKey: 'report.ready',
      organizationId: FILE.organizationId,
      scheduleId: asId<'ReportScheduleId'>('b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e'),
      reportId: FILE.reportId,
      reportTitle: 'Sales by day',
      recipients: ['owner@example.com'],
      fileId: asId<'FileId'>(UPLOAD.fileId),
      fileName: FILE.fileName,
      format: 'csv',
      rowCount: 1,
      generatedAt: new Date('2026-10-26T00:00:00Z'),
    });
    expect(delivered.ok ? null : delivered.error.code).toBe('FORBIDDEN');
  });
});
