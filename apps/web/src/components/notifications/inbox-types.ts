/** What the bell shows: the fields of `NotificationDto` the web renders, plus the badge count. */
export interface InboxItem {
  readonly id: string;
  readonly organizationId: string | null;
  readonly title: string;
  readonly body: string;
  readonly deepLink: string | null;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface InboxSnapshot {
  readonly items: readonly InboxItem[];
  readonly nextCursor: string | null;
  readonly unreadCount: number;
}

export const INBOX_QUERY_KEY = ['notifications', 'inbox'] as const;

/** Optimistic update for "mark these read": the rows flip and the badge drops by the unread ones. */
export function markReadInSnapshot(
  snapshot: InboxSnapshot,
  ids: ReadonlySet<string>,
  readAt: string,
): InboxSnapshot {
  let flipped = 0;
  const items = snapshot.items.map((item) => {
    if (!ids.has(item.id) || item.readAt !== null) return item;
    flipped += 1;
    return { ...item, readAt };
  });
  return { ...snapshot, items, unreadCount: Math.max(0, snapshot.unreadCount - flipped) };
}

/** Optimistic update for "mark all read". */
export function markAllReadInSnapshot(snapshot: InboxSnapshot, readAt: string): InboxSnapshot {
  return {
    ...snapshot,
    items: snapshot.items.map((item) => (item.readAt === null ? { ...item, readAt } : item)),
    unreadCount: 0,
  };
}
