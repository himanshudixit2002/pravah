'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent } from '@pravah/ui-web/components/card';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { CalendarClock, LayoutGrid, Plus, Star } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CollectionEditor } from './collection-editor';
import { windowState, type CollectionOption } from './collection-window';

export interface CollectionsManagerProps {
  readonly orgSlug: string;
  readonly collections: readonly CollectionOption[];
  readonly canManage: boolean;
  readonly timeZone: string;
  /** The server render's clock, so badges never read the browser clock while rendering. */
  readonly now: string;
}

const STATE_BADGE = { always: 'secondary', live: 'success', scheduled: 'info', ended: 'outline' } as const;

/** Collections as cards with their window and size; a sheet edits one or creates a new one. */
export function CollectionsManager({ orgSlug, collections, canManage, timeZone, now }: CollectionsManagerProps) {
  const t = useTranslations('dashboard.catalog.collections');
  const format = useFormatter();
  const [editing, setEditing] = useState<{ collection: CollectionOption | null; opening: number } | null>(null);
  const [openings, setOpenings] = useState(0);

  const open = (collection: CollectionOption | null) => {
    setOpenings((count) => count + 1);
    setEditing({ collection, opening: openings + 1 });
  };
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone });
  // the window ends at the start of the day after its last day
  const lastDay = (iso: string) => day(new Date(Date.parse(iso) - 1).toISOString());
  const windowText = (collection: CollectionOption) => {
    const { visibleFrom: from, visibleUntil: until } = collection;
    if (from && until) return t('window.between', { from: day(from), until: lastDay(until) });
    if (from) return t('window.from', { from: day(from) });
    if (until) return t('window.until', { until: lastDay(until) });
    return t('window.always');
  };

  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <div>
          <Button type="button" leadingIcon={<Plus />} onClick={() => open(null)}>
            {t('new')}
          </Button>
        </div>
      ) : null}
      {collections.length === 0 ? (
        <EmptyState
          icon={<LayoutGrid />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={
            canManage ? (
              <Button type="button" onClick={() => open(null)}>
                {t('new')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {collections.map((collection) => {
            const state = windowState(collection, now);
            return (
              <li key={collection.id}>
                <Card interactive={canManage} className="h-full">
                  <button
                    type="button"
                    className="flex h-full w-full flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl disabled:cursor-default"
                    disabled={!canManage}
                    onClick={() => open(collection)}
                    aria-label={t('edit', { name: collection.name })}
                  >
                    <CardContent className="flex flex-1 flex-col gap-3 p-5">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-display text-lg font-semibold">{collection.name}</h2>
                        <Badge variant={STATE_BADGE[state]} size="sm">
                          {t(`state.${state}`)}
                        </Badge>
                      </div>
                      {collection.description ? (
                        <p className="line-clamp-2 text-sm text-muted-foreground">{collection.description}</p>
                      ) : null}
                      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>{t('productCount', { count: collection.productIds.length })}</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock aria-hidden="true" className="size-3.5" />
                          {windowText(collection)}
                        </span>
                        {collection.isFeatured ? (
                          <span className="inline-flex items-center gap-1 text-accent-foreground">
                            <Star aria-hidden="true" className="size-3.5 text-accent" />
                            {t('featured')}
                          </span>
                        ) : null}
                      </div>
                    </CardContent>
                  </button>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {editing ? (
        <CollectionEditor
          key={`${editing.collection?.id ?? 'new'}-${editing.opening}`}
          orgSlug={orgSlug}
          collection={editing.collection}
          open
          onOpenChange={(next) => (next ? undefined : setEditing(null))}
          timeZone={timeZone}
        />
      ) : null}
    </div>
  );
}
