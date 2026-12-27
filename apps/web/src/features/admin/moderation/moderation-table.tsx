import { type ModerationCaseDto } from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { formatNumber } from '@/i18n/format';
import { DateText } from '../shared/date-text';
import { StatusBadge } from '../shared/status-badge';

/** Reports with what was reported, why, when and how many reports the content has. */
export function ModerationTable({
  cases,
  caseHref,
  selectedId,
}: {
  readonly cases: readonly ModerationCaseDto[];
  readonly caseHref: (caseId: string) => Route;
  readonly selectedId: string | undefined;
}) {
  const t = useTranslations('admin.moderation');
  const locale = useLocale();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.subject')}</TableHead>
          <TableHead>{t('columns.reason')}</TableHead>
          <TableHead className="hidden sm:table-cell">{t('columns.reported')}</TableHead>
          <TableHead className="hidden text-right md:table-cell">{t('columns.reports')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('columns.status')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {cases.map((report) => (
          <TableRow key={report.id} data-state={report.id === selectedId ? 'selected' : undefined}>
            <TableCell>
              <Link
                href={caseHref(report.id)}
                scroll={false}
                aria-label={t('openCase', { subject: t(`subject.${report.subjectType}`) })}
                className="inline-flex flex-col gap-0.5 underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
              >
                <Badge variant="outline" size="sm" className="w-fit">
                  {t(`subject.${report.subjectType}`)}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {report.subjectId.slice(0, 8)}
                </span>
              </Link>
            </TableCell>
            <TableCell>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span>{t(`reasons.${report.reason}`)}</span>
                {report.details ? (
                  <span className="line-clamp-1 max-w-xs text-xs text-muted-foreground">
                    {report.details}
                  </span>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="hidden text-muted-foreground sm:table-cell">
              <DateText value={report.createdAt} />
            </TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">
              {formatNumber(report.openReportsForSubject, { locale })}
            </TableCell>
            <TableCell className="hidden lg:table-cell">
              <StatusBadge kind="moderation" status={report.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
