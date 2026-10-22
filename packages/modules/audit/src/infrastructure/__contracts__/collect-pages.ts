import { type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';

/**
 * Follows `nextCursor` to the end and returns every item in page order. Used by the contract
 * suites to prove a cursor taken inside a run of equal timestamps neither skips nor repeats rows.
 */
export async function collectPages<T>(
  fetchPage: (page: PageRequest) => AsyncResult<Page<T>>,
  limit: number,
  maxPages = 50,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < maxPages; pages += 1) {
    const page = await fetchPage(cursor === null ? { limit } : { limit, cursor });
    if (!page.ok) throw new Error(`page ${pages + 1} failed: ${page.error.code}`);
    items.push(...page.value.items);
    cursor = page.value.nextCursor;
    if (cursor === null) return items;
  }
  throw new Error(`still more rows after ${maxPages} pages`);
}
