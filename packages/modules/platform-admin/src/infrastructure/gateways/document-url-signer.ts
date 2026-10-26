import { type FileUrlDto, type GetFileUrlInput } from '@pravah/files';
import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type Clock,
} from '@pravah/kernel';
import { type DocumentUrlSigner, type SignedDocument } from '../../domain/ports';

/** How long a document link in the reviewer's viewer stays valid. */
export const DOCUMENT_URL_TTL_SECONDS = 600;

/** The slice of `FilesModule` this context calls. */
export interface FilesApi {
  readonly getFileUrl: {
    execute(input: GetFileUrlInput, ctx: ActorContext): AsyncResult<FileUrlDto>;
  };
}

/**
 * Verification documents through the files module: `GetFileUrlUseCase` lets platform admins read
 * any file row and signs a short-lived URL for private documents.
 */
export class FilesDocumentUrlSigner implements DocumentUrlSigner {
  constructor(
    private readonly files: FilesApi,
    private readonly ttlSeconds = DOCUMENT_URL_TTL_SECONDS,
  ) {}

  async sign(fileId: string, ctx: ActorContext): AsyncResult<SignedDocument> {
    const url = await this.files.getFileUrl.execute(
      { fileId, expiresInSeconds: this.ttlSeconds },
      ctx,
    );
    if (!url.ok) return url;
    return ok({
      fileId,
      url: url.value.url,
      expiresAt: url.value.expiresAt === null ? null : new Date(url.value.expiresAt),
    });
  }
}

/** Deterministic fake URLs; ids in `missing` fail like a deleted file. */
export class InMemoryDocumentUrlSigner implements DocumentUrlSigner {
  readonly missing = new Set<string>();

  constructor(
    private readonly clock: Clock,
    private readonly ttlSeconds = DOCUMENT_URL_TTL_SECONDS,
  ) {}

  sign(fileId: string): AsyncResult<SignedDocument> {
    if (this.missing.has(fileId)) return Promise.resolve(err(CommonErrors.NotFound({ fileId })));
    const expiresAt = new Date(this.clock.now().getTime() + this.ttlSeconds * 1000);
    return Promise.resolve(
      ok({
        fileId,
        url: `https://files.invalid/verification/${fileId}?expires=${expiresAt.getTime()}`,
        expiresAt,
      }),
    );
  }
}
