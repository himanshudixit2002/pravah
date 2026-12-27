import { cn } from '@/lib/cn';
import { formatDate } from '@/i18n/format';
import { Card } from '@pravah/ui-web/components/card';
import { MapPin, Navigation } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { directionsHref, formatAddress, geoHref } from '../model/contact-links';
import { formatRange, hasHours, weekRows, weekdayName } from '../model/hours';
import { type LocationView, type Weekday, type WeeklyHours } from '../model/types';

const UPCOMING_HOLIDAYS_SHOWN = 3;

/** The week's opening hours with today highlighted, and the next published holidays. */
export function HoursCard({
  hours,
  holidays,
  today,
  todayIso,
  timeZone,
}: {
  readonly hours: WeeklyHours;
  readonly holidays: readonly string[];
  readonly today: Weekday;
  /** `YYYY-MM-DD` in the business's time zone, to list only upcoming holidays. */
  readonly todayIso: string;
  readonly timeZone: string;
}) {
  const t = useTranslations('public.storefront.hours');
  const locale = useLocale();
  if (!hasHours(hours)) return null;
  const upcoming = holidays.filter((date) => date >= todayIso).sort().slice(0, UPCOMING_HOLIDAYS_SHOWN);
  return (
    <Card className="p-5">
      <h3 className="mb-3 font-display text-base font-semibold">{t('title')}</h3>
      <table className="w-full text-sm">
        <caption className="sr-only">{t('title')}</caption>
        <tbody>
          {weekRows(hours, today).map((row) => (
            <tr key={row.day} className={cn(row.isToday && 'font-semibold text-foreground')} aria-current={row.isToday ? 'date' : undefined}>
              <th scope="row" className="py-1 pr-4 text-left font-normal">
                {weekdayName(row.day, locale)}
                {row.isToday ? <span className="ml-2 text-xs font-semibold text-primary">{t('today')}</span> : null}
              </th>
              <td className="py-1 text-right tabular-nums text-muted-foreground">
                {row.ranges.length === 0 ? t('closed') : row.ranges.map((range) => formatRange(range, locale)).join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {upcoming.length > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {t('holidays', { dates: upcoming.map((date) => formatDate(`${date}T12:00:00Z`, { locale, timeZone })).join(', ') })}
        </p>
      ) : null}
    </Card>
  );
}

/**
 * A lightweight map preview (no tiles, no third-party scripts: `TODO(later-map-provider)`): the
 * pin and address on the brand gradient, with directions and "open in maps" links.
 */
export function LocationCard({ name, location }: { readonly name: string; readonly location: LocationView | null }) {
  const t = useTranslations('public.storefront');
  if (!location) {
    return <Card className="p-5 text-sm text-muted-foreground">{t('map.noLocation')}</Card>;
  }
  const address = formatAddress(location);
  const directions = directionsHref({ location: location.location, address });
  const geo = geoHref(location.location, name);
  return (
    <Card className="overflow-hidden">
      <div role="img" aria-label={t('map.label', { name })} className="relative h-40 bg-gradient-to-br from-primary/15 via-muted to-accent/15">
        <svg aria-hidden="true" viewBox="0 0 400 160" preserveAspectRatio="none" className="absolute inset-0 size-full text-border">
          <path d="M0 110 C80 90 120 130 200 105 S320 70 400 95" fill="none" stroke="currentColor" strokeWidth="10" />
          <path d="M140 0 L170 160 M290 0 L250 160" fill="none" stroke="currentColor" strokeWidth="6" />
        </svg>
        <span className="absolute top-1/2 left-1/2 flex size-12 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
          <MapPin aria-hidden="true" className="size-6" />
        </span>
      </div>
      <div className="space-y-3 p-5">
        <p className="text-sm font-medium text-foreground">{location.name}</p>
        {address ? <p className="text-sm text-muted-foreground">{address}</p> : null}
        <div className="flex flex-wrap gap-3 text-sm font-semibold">
          {directions ? (
            <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              <Navigation aria-hidden="true" className="size-4" />
              {t('contact.directions')}
            </a>
          ) : null}
          {geo ? (
            <a href={geo} className="inline-flex items-center gap-1.5 rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              <MapPin aria-hidden="true" className="size-4" />
              {t('map.openInMaps')}
            </a>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
