import 'server-only';
import { getPublicFileUrl } from '@/server/query';

/**
 * Public URLs of product images (product images are public files, so their URLs never expire and
 * are cached for hours by `getPublicFileUrl`). Resolved in parallel, never one after another.
 * Files that are private, missing or still uploading resolve to `null`.
 */
export async function publicUrlsFor(
  fileIds: readonly (string | null)[],
): Promise<Record<string, string | null>> {
  const unique = [...new Set(fileIds.filter((id): id is string => id !== null))];
  const urls = await Promise.all(unique.map((fileId) => getPublicFileUrl(fileId)));
  return Object.fromEntries(unique.map((fileId, index) => [fileId, urls[index]?.url ?? null]));
}
