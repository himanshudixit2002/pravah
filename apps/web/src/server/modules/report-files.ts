import { type FilesModule } from '@pravah/files';
import { CommonErrors, asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  type FileId,
  type ReportDeliveryPort,
  type ReportFile,
  type ReportFileStore,
} from '@pravah/reporting';

/** The request actor's context in an organization, or null when they are not an active member. */
export type OrganizationContextResolver = (organizationId: string) => Promise<ActorContext | null>;

/** The two files use cases an export needs (a `FilesModule` fits). */
export interface ReportUploadUseCases {
  readonly requestUpload: Pick<FilesModule['requestUpload'], 'execute'>;
  readonly finalizeUpload: {
    execute(...args: Parameters<FilesModule['finalizeUpload']['execute']>): AsyncResult<unknown>;
  };
}

/** Uploads bytes to a signed upload URL (a `SupabaseClient` fits; the token authorises it). */
export interface SignedUploadStorage {
  readonly storage: {
    from(bucket: string): {
      uploadToSignedUrl(
        path: string,
        token: string,
        body: Uint8Array,
        options: { contentType: string },
      ): Promise<{ error: { message: string } | null }>;
    };
  };
}

export interface FilesReportFileStoreDeps {
  readonly files: ReportUploadUseCases;
  readonly storage: SignedUploadStorage;
  readonly contextFor: OrganizationContextResolver;
}

/** `text/csv; charset=utf-8` → `text/csv`: the files module allows bare media types. */
export function mediaTypeOf(contentType: string): string {
  return (contentType.split(';')[0] ?? contentType).trim().toLowerCase();
}

/**
 * Report exports (`ExportReport`) as private `export` files of the organization, through the files
 * module's own three steps (request → upload to the signed URL → finalize), as the member who asked
 * for the export: quota, permission (`file.upload`) and the audit trail apply as for any upload.
 */
export class FilesReportFileStore implements ReportFileStore {
  constructor(private readonly deps: FilesReportFileStoreDeps) {}

  async save(file: ReportFile): AsyncResult<FileId> {
    const ctx = await this.deps.contextFor(file.organizationId);
    if (!ctx) return err(CommonErrors.Forbidden({ reason: 'not an active member' }));
    const body = new TextEncoder().encode(file.content);
    const contentType = mediaTypeOf(file.contentType);
    const upload = await this.deps.files.requestUpload.execute(
      { purpose: 'export', contentType, sizeBytes: body.byteLength, fileName: file.fileName },
      ctx,
    );
    if (!upload.ok) return upload;
    const { bucket, path, token, fileId } = upload.value;
    const uploaded = await this.deps.storage.storage
      .from(bucket)
      .uploadToSignedUrl(path, token, body, { contentType });
    if (uploaded.error) {
      return err(
        CommonErrors.Unexpected({ reason: `report upload failed: ${uploaded.error.message}` }),
      );
    }
    const finalized = await this.deps.files.finalizeUpload.execute(
      { fileId, sizeBytes: body.byteLength },
      ctx,
    );
    if (!finalized.ok) return finalized;
    return ok(asId<'FileId'>(fileId));
  }
}

/**
 * Scheduled reports are run and emailed by the event worker (`scheduled_reports` job); the web
 * process only stores schedules, so its composition refuses to deliver instead of pretending to.
 */
export const workerOnlyReportDelivery: ReportDeliveryPort = {
  deliver: () =>
    Promise.resolve(
      err(
        CommonErrors.Forbidden({ reason: 'scheduled reports are delivered by the event worker' }),
      ),
    ),
};
