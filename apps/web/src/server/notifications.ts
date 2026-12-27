import 'server-only';
import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type InboxSnapshot } from '@/components/notifications/inbox-types';
import { type Container } from './container';

export const INBOX_PAGE_SIZE = 20;

/** One inbox page plus the badge count, read in parallel (the bell needs both). */
export async function loadInbox(
  container: Pick<Container, 'notifications'>,
  ctx: ActorContext,
  options: { readonly cursor?: string; readonly unreadOnly?: boolean } = {},
): AsyncResult<InboxSnapshot> {
  const { queries } = container.notifications;
  const [page, unread] = await Promise.all([
    queries.listInbox.execute(
      {
        limit: INBOX_PAGE_SIZE,
        ...(options.cursor ? { cursor: options.cursor } : {}),
        ...(options.unreadOnly ? { unreadOnly: true } : {}),
      },
      ctx,
    ),
    queries.unreadCount.execute({}, ctx),
  ]);
  if (!page.ok) return page;
  if (!unread.ok) return unread;
  return ok({
    items: page.value.items.map((item) => ({
      id: item.id,
      organizationId: item.organizationId,
      title: item.title,
      body: item.body,
      deepLink: item.deepLink,
      readAt: item.readAt,
      createdAt: item.createdAt,
    })),
    nextCursor: page.value.nextCursor,
    unreadCount: unread.value.count,
  });
}
