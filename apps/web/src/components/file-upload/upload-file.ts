import { type FileDto, type FilePurpose, type RequestUploadOutput } from '@pravah/files';
import { type ActionError, type ActionResult } from '@/lib/actions/action-result';

export interface UploadDependencies {
  readonly requestUpload: (input: {
    readonly orgSlug?: string;
    readonly purpose: FilePurpose;
    readonly contentType: string;
    readonly sizeBytes: number;
    readonly fileName?: string;
  }) => Promise<ActionResult<RequestUploadOutput>>;
  /** PUTs the bytes to the signed target (Supabase Storage `uploadToSignedUrl` in the browser). */
  readonly putObject: (
    target: RequestUploadOutput,
    file: File,
  ) => Promise<{ readonly error: string | null }>;
  readonly finalizeUpload: (input: {
    readonly orgSlug?: string;
    readonly fileId: string;
    readonly sizeBytes?: number;
    readonly width?: number;
    readonly height?: number;
  }) => Promise<ActionResult<FileDto>>;
  /** Pixel size of an image, or null (not an image, or the browser cannot decode it). */
  readonly measureImage: (
    file: File,
  ) => Promise<{ readonly width: number; readonly height: number } | null>;
}

export type UploadOutcome =
  | { readonly ok: true; readonly file: FileDto }
  | {
      readonly ok: false;
      readonly stage: 'request' | 'upload' | 'finalize';
      readonly error: ActionError | string;
    };

/**
 * One file through the files module's three steps: request a signed target, upload the bytes,
 * finalize (storage confirms size and type; the row becomes `ready`). Stops at the first failure
 * and says which step failed, so the UI can offer the right retry.
 */
export async function uploadOneFile(
  file: File,
  options: { readonly purpose: FilePurpose; readonly orgSlug?: string },
  deps: UploadDependencies,
): Promise<UploadOutcome> {
  const scope = options.orgSlug ? { orgSlug: options.orgSlug } : {};
  const requested = await deps.requestUpload({
    ...scope,
    purpose: options.purpose,
    contentType: file.type,
    sizeBytes: file.size,
    ...(file.name ? { fileName: file.name.slice(0, 255) } : {}),
  });
  if (!requested.ok) return { ok: false, stage: 'request', error: requested.error };
  const put = await deps.putObject(requested.data, file);
  if (put.error !== null) return { ok: false, stage: 'upload', error: put.error };
  const dimensions = file.type.startsWith('image/') ? await deps.measureImage(file) : null;
  const finalized = await deps.finalizeUpload({
    ...scope,
    fileId: requested.data.fileId,
    sizeBytes: file.size,
    ...(dimensions ?? {}),
  });
  if (!finalized.ok) return { ok: false, stage: 'finalize', error: finalized.error };
  return { ok: true, file: finalized.data };
}
