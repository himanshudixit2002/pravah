import { ok, type AsyncResult, type IdGenerator, type UserId } from '@pravah/kernel';
import { type ExportFileStore } from '../../domain/ports';
import { type DataExportJobId, type FileId } from '../../domain/types';

export interface StoredExportFile {
  readonly fileId: FileId;
  readonly userId: UserId;
  readonly jobId: DataExportJobId;
  readonly content: string;
  readonly contentType: string;
}

/** Keeps export archives in memory; the production adapter uploads to the files module's private bucket. */
export class InMemoryExportFileStore implements ExportFileStore {
  private readonly files = new Map<FileId, StoredExportFile>();

  constructor(private readonly ids: IdGenerator) {}

  store(input: {
    readonly userId: UserId;
    readonly jobId: DataExportJobId;
    readonly content: string;
    readonly contentType: 'application/json';
  }): AsyncResult<FileId> {
    const fileId = this.ids.next<'FileId'>();
    this.files.set(fileId, { fileId, ...input });
    return Promise.resolve(ok(fileId));
  }

  get(fileId: FileId): StoredExportFile | undefined {
    return this.files.get(fileId);
  }

  all(): readonly StoredExportFile[] {
    return [...this.files.values()];
  }
}
