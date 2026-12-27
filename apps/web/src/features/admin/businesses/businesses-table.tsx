import { type BusinessSummaryDto } from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { BadgeCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { formatNumber } from '@/i18n/format';
import { DateText } from '../shared/date-text';
import { StatusBadge } from '../shared/status-badge';

export interface BusinessesTableProps {
  readonly businesses: readonly BusinessSummaryDto[];
  /** Plan names by code (codes show as-is for plans that no longer exist). */
  readonly planNames: Readonly<Record<string, string>>;
  /** The current list URL with `?business=<id>` added: opens the detail drawer. */
  readonly detailHref: (organizationId: string) => Route;
  readonly selectedId: string | undefined;
}

/** The business list, rendered on the server for the URL's search and filters. */
export function BusinessesTable({
  businesses,
  planNames,
  detailHref,
  selectedId,
}: BusinessesTableProps) {
  const t = useTranslations('admin.businesses');
  const locale = useLocale();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.business')}</TableHead>
          <TableHead>{t('columns.status')}</TableHead>
          <TableHead className="hidden md:table-cell">{t('columns.plan')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('columns.owner')}</TableHead>
          <TableHead className="hidden text-right lg:table-cell">{t('columns.members')}</TableHead>
          <TableHead className="hidden sm:table-cell">{t('columns.created')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {businesses.map((business) => (
          <TableRow key={business.id} data-state={business.id === selectedId ? 'selected' : undefined}>
            <TableCell>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <Link
                    href={detailHref(business.id)}
                    scroll={false}
                    aria-label={t('open', { name: business.displayName })}
                    className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
                  >
                    {business.displayName}
                  </Link>
                  {business.verifiedAt ? (
                    <Badge variant="info" size="sm" icon={<BadgeCheck aria-hidden="true" />}>
                      {t('verified')}
                    </Badge>
                  ) : null}
                </span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  /{business.slug}
                </span>
              </div>
            </TableCell>
            <TableCell>
              <StatusBadge kind="business" status={business.status} />
            </TableCell>
            <TableCell className="hidden md:table-cell">
              {planNames[business.planCode] ?? business.planCode}
            </TableCell>
            <TableCell className="hidden lg:table-cell">
              <div className="flex min-w-0 flex-col">
                <span className="truncate">{business.ownerName ?? business.ownerEmail ?? '—'}</span>
                {business.ownerName && business.ownerEmail ? (
                  <span className="truncate text-xs text-muted-foreground">{business.ownerEmail}</span>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="hidden text-right tabular-nums lg:table-cell">
              {formatNumber(business.memberCount, { locale })}
            </TableCell>
            <TableCell className="hidden text-muted-foreground sm:table-cell">
              <DateText value={business.createdAt} format="short" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
