import { type InfiniteData } from '@tanstack/react-query';
import { type InboxItem, type InboxSnapshot } from '@/components/notifications/inbox-types';

/**
 * The inbox page keeps every loaded page (TanStack `useInfiniteQuery`); these pure helpers apply
 * optimistic "mark read" to all of them and read the list and the badge count back out.
 */
export type InboxPages = InfiniteData<InboxSnapshot, string | null>;

export const CUSTOMER_INBOX_KEY = ['customer', 'notifications'] as const;
export type InboxFilter = 'all' | 'unread';

export function inboxQueryKey(filter: InboxFilter) {
  return [...CUSTOMER_INBOX_KEY, filter] as const;
}

/** The first page rendered on the server, as the infinite query's starting data. */
export function firstPage(snapshot: InboxSnapshot): InboxPages {
  return { pages: [snapshot], pageParams: [null] };
}

/** Every loaded row once (a row can move between pages when new notifications arrive). */
export function inboxItems(data: InboxPages | undefined): InboxItem[] {
  if (!data) return [];
  const seen = new Set<string>();
  return data.pages.flatMap((page) =>
    page.items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }),
  );
}

/** The newest page carries the freshest count. */
export function unreadCountOf(data: InboxPages | undefined): number {
  return data?.pages[0]?.unreadCount ?? 0;
}

export function markReadInPages(
  data: InboxPages,
  ids: ReadonlySet<string>,
  readAt: string,
): InboxPages {
  const flipped = new Set<string>();
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => {
      if (!ids.has(item.id) || item.readAt !== null) return item;
      flipped.add(item.id);
      return { ...item, readAt };
    }),
  }));
  return {
    pageParams: [...data.pageParams],
    pages: pages.map((page) => ({
      ...page,
      unreadCount: Math.max(0, page.unreadCount - flipped.size),
    })),
  };
}

export function markAllReadInPages(data: InboxPages, readAt: string): InboxPages {
  return {
    pageParams: [...data.pageParams],
    pages: data.pages.map((page) => ({
      ...page,
      unreadCount: 0,
      items: page.items.map((item) => (item.readAt === null ? { ...item, readAt } : item)),
    })),
  };
}
