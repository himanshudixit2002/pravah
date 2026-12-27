import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { ANALYTICS_RANGES, type AnalyticsRange } from '../model/analytics';
import { adminPaths } from '../shared/paths';

/** The overview's period as links (`?range=90d`), so a period can be shared and bookmarked. */
export function RangePicker({ current }: { readonly current: AnalyticsRange }) {
  const t = useTranslations('admin.overview.range');
  return (
    <nav aria-label={t('label')}>
      <ul className="inline-flex h-10 items-center gap-0.5 rounded-md border border-border bg-background p-0.5">
        {ANALYTICS_RANGES.map((range) => {
          const active = range === current;
          return (
            <li key={range} className="h-full">
              <Link
                href={adminPaths.overview(range)}
                scroll={false}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex h-full items-center rounded-sm px-3 text-sm font-medium transition-colors duration-fast',
                  'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(range)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
