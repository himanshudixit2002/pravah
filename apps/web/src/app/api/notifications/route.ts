import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { getRequestActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { loadInbox } from '@/server/notifications';

const QuerySchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  unreadOnly: z.enum(['true', 'false']).optional(),
});

const PRIVATE = { 'Cache-Control': 'private, no-store' } as const;

/**
 * The signed-in user's inbox page and unread count, for the notification bell (TanStack Query
 * fetches it; reads belong in GET handlers, mutations in Server Actions).
 */
export async function GET(request: NextRequest): Promise<Response> {
  const parsed = QuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return Response.json({ error: 'VALIDATION_FAILED' }, { status: 400, headers: PRIVATE });
  }
  const [actor, container] = await Promise.all([getRequestActor(), getContainer()]);
  if (!actor.session) {
    return Response.json({ error: 'UNAUTHENTICATED' }, { status: 401, headers: PRIVATE });
  }
  const inbox = await loadInbox(container, actor.ctx, {
    ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    unreadOnly: parsed.data.unreadOnly === 'true',
  });
  if (!inbox.ok) {
    container.platform.logger.warn('inbox load failed', { code: inbox.error.code });
    return Response.json({ error: inbox.error.code }, { status: 500, headers: PRIVATE });
  }
  return Response.json(inbox.value, { headers: PRIVATE });
}
