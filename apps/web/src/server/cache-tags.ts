import 'server-only';
import { revalidateTag, updateTag } from 'next/cache';
import { cacheTags } from '@/lib/cache-tags';

export { cacheTags };

/**
 * Invalidation after a write. `refreshTags` is for Server Actions whose author should see the change
 * at once (read-your-writes, `updateTag`); `expireTags` for everyone else's copy of public data
 * (stale-while-revalidate with the `max` profile, also usable from Route Handlers and workers).
 */
export function refreshTags(...tags: readonly string[]): void {
  for (const tag of tags) updateTag(tag);
}

export function expireTags(...tags: readonly string[]): void {
  for (const tag of tags) revalidateTag(tag, 'max');
}
