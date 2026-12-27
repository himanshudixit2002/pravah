'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { BadgeCheck, Gift, MapPin, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { businessPath } from '../model/paths';
import { clusterPoints, clusterRadius, project, type MapCluster } from '../model/map-clusters';
import { type MapPointView } from '../model/types';

const VIEWPORT = { width: 800, height: 500, padding: 48 } as const;
const CELL_PX = 44;

/**
 * The directory's map view: businesses projected onto a lightweight canvas and clustered, with
 * keyboard-focusable markers and a list of the businesses under the chosen marker. No tiles and no
 * third-party scripts. TODO(later-map-provider): swap the canvas for a map provider's tiles behind
 * the same props once one is chosen.
 */
export function DirectoryMap({ points }: { readonly points: readonly MapPointView[] }) {
  const t = useTranslations('public.directory.map');
  const [selected, setSelected] = useState<string | null>(null);
  const clusters = useMemo(
    () => clusterPoints(project(points, (point) => point.location, VIEWPORT), CELL_PX, (point) => point.id),
    [points],
  );
  const active: MapCluster<MapPointView> | undefined = clusters.find((cluster) => cluster.key === selected);

  if (points.length === 0) {
    return <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{t('noLocations')}</p>;
  }

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label={t('label')}
        className="relative w-full overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-primary/5 via-card to-accent/5"
        style={{ aspectRatio: `${VIEWPORT.width} / ${VIEWPORT.height}` }}
      >
        <svg aria-hidden="true" viewBox={`0 0 ${VIEWPORT.width} ${VIEWPORT.height}`} className="absolute inset-0 size-full text-border">
          <defs>
            <pattern id="directory-map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M40 0H0V40" fill="none" stroke="currentColor" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#directory-map-grid)" opacity="0.6" />
        </svg>
        {clusters.map((cluster) => {
          const count = cluster.items.length;
          const single = count === 1 ? cluster.items[0] : undefined;
          const size = clusterRadius(count) * 2;
          const style = {
            left: `${(cluster.x / VIEWPORT.width) * 100}%`,
            top: `${(cluster.y / VIEWPORT.height) * 100}%`,
            width: size,
            height: size,
          };
          return single ? (
            <Link
              key={cluster.key}
              href={businessPath(single.slug) as Route}
              style={style}
              title={single.name}
              className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-card outline-none hover:scale-110 focus-visible:ring-4 focus-visible:ring-ring motion-reduce:hover:scale-100 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              <MapPin aria-hidden="true" className="size-3.5" />
              <span className="sr-only">{single.name}</span>
            </Link>
          ) : (
            <button
              key={cluster.key}
              type="button"
              style={style}
              aria-pressed={selected === cluster.key}
              aria-label={t('cluster', { count })}
              onClick={() => setSelected((current) => (current === cluster.key ? null : cluster.key))}
              className={cn(
                'absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-bold shadow-md ring-2 ring-card outline-none hover:scale-110 focus-visible:ring-4 focus-visible:ring-ring motion-reduce:hover:scale-100 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
                selected === cluster.key ? 'bg-accent text-accent-foreground' : 'bg-primary text-primary-foreground',
              )}
            >
              {count}
            </button>
          );
        })}
        <p className="absolute right-3 bottom-2 text-2xs text-muted-foreground">{t('approximate')}</p>
      </div>
      {active ? (
        <section aria-label={t('inArea')} className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold">{t('cluster', { count: active.items.length })}</h3>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('close')} onClick={() => setSelected(null)}>
              <X aria-hidden="true" />
            </Button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {active.items.map((point) => (
              <li key={point.id}>
                <Link
                  href={businessPath(point.slug) as Route}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MapPin aria-hidden="true" className="size-4 text-primary" />
                  <span className="min-w-0 flex-1 truncate font-medium">{point.name}</span>
                  {point.isVerified ? <BadgeCheck aria-hidden="true" className="size-4 text-info" /> : null}
                  {point.hasLiveOffers ? <Gift aria-hidden="true" className="size-4 text-accent" /> : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
