import 'server-only';
import { getPublicFileUrl } from '@/server/query';
import { type ImageView } from '../model/types';

/**
 * Public images by file id, through the files module (`files_public_ref`: public, ready files only;
 * a private or missing file resolves to `null` and the UI shows its fallback). URLs are cached for
 * hours by the shell's helper; `next/image` resizes and converts them (AVIF/WebP) per viewport.
 */
export async function resolveImage(fileId: string | null | undefined, alt: string): Promise<ImageView | null> {
  if (!fileId) return null;
  const file = await getPublicFileUrl(fileId);
  return file ? { src: file.url, alt } : null;
}

/** Resolves several images in parallel, dropping the ones that are not public. */
export async function resolveImages(
  fileIds: readonly string[],
  altFor: (index: number) => string,
): Promise<ImageView[]> {
  const images = await Promise.all(fileIds.map((fileId, index) => resolveImage(fileId, altFor(index))));
  return images.filter((image): image is ImageView => image !== null);
}
