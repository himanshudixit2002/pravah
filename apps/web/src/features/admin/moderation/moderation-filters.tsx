'use client';

import { MODERATION_STATUSES, MODERATION_SUBJECT_TYPES } from '@pravah/platform-admin';
import { useTranslations } from 'next-intl';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { cn } from '@/lib/cn';
import { UrlSelectFilter } from '../shared/url-filters';

const ALL = 'all';

/**
 * Reports by content type (tabs synced to `?type=`) and by status (the open queue by default).
 */
export function ModerationFilters() {
  const t = useTranslations('admin.moderation');
  const tStatus = useTranslations('admin.status.moderation');
  const { searchParams, update, pending } = useTableUrl();
  const current = searchParams.get('type') ?? ALL;
  const tabs = [ALL, ...MODERATION_SUBJECT_TYPES] as const;
  return (
    <div className="grid w-full gap-3">
      <div
        role="group"
        aria-label={t('filters.type')}
        className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1"
      >
        {tabs.map((tab) => {
          const active = tab === current;
          return (
            <button
              key={tab}
              type="button"
              aria-pressed={active}
              disabled={pending}
              onClick={() => update({ filters: { type: tab === ALL ? null : tab } })}
              className={cn(
                'h-8 shrink-0 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors duration-fast',
                'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`subjects.${tab}`)}
            </button>
          );
        })}
      </div>
      <UrlSelectFilter
        param="status"
        label={t('filters.status')}
        defaultValue="open"
        options={MODERATION_STATUSES.map((status) => ({ value: status, label: tStatus(status) }))}
      />
    </div>
  );
}
