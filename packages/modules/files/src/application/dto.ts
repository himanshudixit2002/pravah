import { type FileDto } from '../contracts/file-dto';
import { type StoredFile } from '../domain/file';

/** The contract shape of a file row: ids as strings, dates as ISO strings. */
export function toFileDto(file: StoredFile): FileDto {
  const s = file.snapshot();
  return {
    id: s.id,
    organizationId: s.organizationId,
    ownerUserId: s.ownerUserId,
    bucket: s.bucket,
    path: s.path,
    contentType: s.contentType,
    fileName: s.fileName,
    sizeBytes: s.sizeBytes,
    width: s.width,
    height: s.height,
    visibility: s.visibility,
    purpose: s.purpose,
    status: s.status,
    ownerType: s.ownerType,
    ownerId: s.ownerId,
    checksum: s.checksum,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    deletedAt: s.deletedAt === null ? null : s.deletedAt.toISOString(),
  };
}
