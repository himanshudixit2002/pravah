import { describe, expect, it, vi } from 'vitest';
import { uploadOneFile, type UploadDependencies } from './upload-file';

const target = {
  fileId: '7f0c7f84-9f6f-4f25-b0a4-5d6a5c1e9b11',
  uploadUrl: 'http://127.0.0.1:54321/storage/v1/object/upload/sign/public-media/x.png?token=t',
  token: 't',
  bucket: 'public-media' as const,
  path: 'org/logo/x.png',
  contentType: 'image/png',
  maxBytes: 10_000_000,
  expiresAt: '2026-10-26T13:00:00.000Z',
};

function deps(overrides: Partial<UploadDependencies> = {}): UploadDependencies {
  return {
    requestUpload: vi.fn().mockResolvedValue({ ok: true, data: target }),
    putObject: vi.fn().mockResolvedValue({ error: null }),
    finalizeUpload: vi.fn().mockResolvedValue({ ok: true, data: { id: target.fileId } }),
    measureImage: vi.fn().mockResolvedValue({ width: 640, height: 480 }),
    ...overrides,
  };
}

const logo = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

describe('uploadOneFile', () => {
  it('requests a target, uploads the bytes and finalizes with the image size', async () => {
    const d = deps();
    const outcome = await uploadOneFile(logo, { purpose: 'logo', orgSlug: 'acme' }, d);
    expect(outcome).toEqual({ ok: true, file: { id: target.fileId } });
    expect(d.requestUpload).toHaveBeenCalledWith({
      orgSlug: 'acme',
      purpose: 'logo',
      contentType: 'image/png',
      sizeBytes: 4,
      fileName: 'logo.png',
    });
    expect(d.putObject).toHaveBeenCalledWith(target, logo);
    expect(d.finalizeUpload).toHaveBeenCalledWith({
      orgSlug: 'acme',
      fileId: target.fileId,
      sizeBytes: 4,
      width: 640,
      height: 480,
    });
  });

  it('stops at the failing step', async () => {
    const error = { code: 'FILE_QUOTA_EXCEEDED', message: 'full', fieldErrors: {} };
    const refused = deps({ requestUpload: vi.fn().mockResolvedValue({ ok: false, error }) });
    expect(await uploadOneFile(logo, { purpose: 'logo' }, refused)).toEqual({
      ok: false,
      stage: 'request',
      error,
    });
    expect(refused.putObject).not.toHaveBeenCalled();

    const offline = deps({ putObject: vi.fn().mockResolvedValue({ error: 'network' }) });
    expect(await uploadOneFile(logo, { purpose: 'logo' }, offline)).toEqual({
      ok: false,
      stage: 'upload',
      error: 'network',
    });
    expect(offline.finalizeUpload).not.toHaveBeenCalled();
  });

  it('does not measure documents', async () => {
    const d = deps();
    const pdf = new File(['%PDF'], 'bill.pdf', { type: 'application/pdf' });
    await uploadOneFile(pdf, { purpose: 'receipt', orgSlug: 'acme' }, d);
    expect(d.measureImage).not.toHaveBeenCalled();
  });
});
