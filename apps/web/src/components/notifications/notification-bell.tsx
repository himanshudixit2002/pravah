'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { ErrorState } from '@pravah/ui-web/components/error-state';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@pravah/ui-web/components/sheet';
import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { toast } from '@pravah/ui-web/components/toaster';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useState } from 'react';
import { markAllNotificationsRead, markNotificationsRead } from '@/server/actions/notifications';
import { webPathForDeepLink } from './deep-link';
import {
  INBOX_QUERY_KEY,
  markAllReadInSnapshot,
  markReadInSnapshot,
  type InboxItem,
  type InboxSnapshot,
} from './inbox-types';

async function fetchInbox(): Promise<InboxSnapshot> {
  const response = await fetch('/api/notifications', { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`inbox request failed with ${response.status}`);
  return (await response.json()) as InboxSnapshot;
}

export interface NotificationBellProps {
  /** organization id → slug, to turn business deep links into dashboard URLs. */
  readonly organizationSlugs: Readonly<Record<string, string>>;
}

/**
 * Unread badge plus the inbox in a sheet. The first page is prefetched on the server (see the
 * dashboard layout) and hydrated into this query; marking read updates the cache optimistically
 * and rolls back with a toast if the Server Action fails.
 */
export function NotificationBell({ organizationSlugs }: NotificationBellProps) {
  const t = useTranslations('dashboard.shell.notifications');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const inbox = useQuery({
    queryKey: INBOX_QUERY_KEY,
    queryFn: fetchInbox,
    refetchInterval: 120_000,
  });

  const optimistic = async (update: (snapshot: InboxSnapshot) => InboxSnapshot) => {
    await queryClient.cancelQueries({ queryKey: INBOX_QUERY_KEY });
    const previous = queryClient.getQueryData<InboxSnapshot>(INBOX_QUERY_KEY);
    if (previous) queryClient.setQueryData(INBOX_QUERY_KEY, update(previous));
    return { previous };
  };
  const rollback = (
    context: { previous?: InboxSnapshot | undefined } | undefined,
    message: string,
  ) => {
    if (context?.previous) queryClient.setQueryData(INBOX_QUERY_KEY, context.previous);
    toast.error(message);
  };
  const settle = () => queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });

  const markRead = useMutation({
    mutationFn: async (ids: readonly string[]) => {
      const result = await markNotificationsRead({ ids: [...ids] });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
    onMutate: (ids) =>
      optimistic((s) => markReadInSnapshot(s, new Set(ids), new Date().toISOString())),
    onError: (error, _ids, context) => rollback(context, error.message),
    onSettled: settle,
  });
  const markAll = useMutation({
    mutationFn: async () => {
      const result = await markAllNotificationsRead({});
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
    onMutate: () => optimistic((s) => markAllReadInSnapshot(s, new Date().toISOString())),
    onError: (error, _variables, context) => rollback(context, error.message),
    onSettled: settle,
  });

  const unread = inbox.data?.unreadCount ?? 0;
  const openItem = (item: InboxItem) => {
    if (item.readAt === null) markRead.mutate([item.id]);
    const path = webPathForDeepLink(item.deepLink, (id) => organizationSlugs[id]);
    if (path) {
      setOpen(false);
      router.push(path as Route);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`${t('label')}: ${t('unread', { count: unread })}`}
        >
          {unread > 0 ? <BellRing aria-hidden="true" /> : <Bell aria-hidden="true" />}
          {unread > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[0.625rem] leading-5 font-semibold text-accent-foreground tabular-nums">
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border p-4">
          <div className="flex items-center justify-between gap-2 pr-8">
            <SheetTitle>{t('title')}</SheetTitle>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<CheckCheck />}
              disabled={unread === 0 || markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              {t('markAllRead')}
            </Button>
          </div>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto" aria-live="polite">
          {inbox.isPending ? (
            <div className="space-y-3 p-4" aria-busy="true">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : inbox.isError ? (
            <ErrorState
              size="sm"
              className="m-4"
              description={t('loadFailed')}
              onRetry={async () => {
                await inbox.refetch();
              }}
            />
          ) : inbox.data.items.length === 0 ? (
            <EmptyState
              size="sm"
              className="m-4"
              icon={<Bell />}
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          ) : (
            <ul className="divide-y divide-border">
              {inbox.data.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openItem(item)}
                    className={cn(
                      'flex w-full gap-3 px-4 py-3 text-left outline-none hover:bg-muted focus-visible:bg-muted',
                      item.readAt === null && 'bg-primary/5',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        item.readAt === null ? 'bg-primary' : 'bg-transparent',
                      )}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-sm font-medium text-foreground">
                        {item.title}
                      </span>
                      <span className="line-clamp-2 block text-sm text-muted-foreground">
                        {item.body}
                      </span>
                      <time
                        dateTime={item.createdAt}
                        className="block text-xs text-muted-foreground"
                      >
                        {format.relativeTime(new Date(item.createdAt), now)}
                      </time>
                    </span>
                    {item.readAt === null ? (
                      <span className="sr-only">{t('unread', { count: 1 })}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
