import { type VerificationRequestDto } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { DateText } from '../shared/date-text';
import { adminPaths } from '../shared/paths';
import { StatusBadge } from '../shared/status-badge';

/** Verification requests with their business, documents and decision. */
export function VerificationTable({
  requests,
}: {
  readonly requests: readonly VerificationRequestDto[];
}) {
  const t = useTranslations('admin.verification');
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('columns.business')}</TableHead>
          <TableHead className="hidden sm:table-cell">{t('columns.submitted')}</TableHead>
          <TableHead className="hidden md:table-cell">{t('columns.documents')}</TableHead>
          <TableHead>{t('columns.status')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('columns.decided')}</TableHead>
          <TableHead>
            <span className="sr-only">{t('review')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => (
          <TableRow key={request.id}>
            <TableCell>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{request.businessName}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  /{request.businessSlug}
                </span>
              </div>
            </TableCell>
            <TableCell className="hidden text-muted-foreground sm:table-cell">
              <DateText value={request.createdAt} />
            </TableCell>
            <TableCell className="hidden md:table-cell">
              {t('documentCount', { count: request.documentFileIds.length })}
            </TableCell>
            <TableCell>
              <StatusBadge kind="verification" status={request.status} />
            </TableCell>
            <TableCell className="hidden text-muted-foreground lg:table-cell">
              {request.decidedAt ? <DateText value={request.decidedAt} /> : '—'}
            </TableCell>
            <TableCell className="text-right">
              <Button asChild size="sm" variant={request.status === 'pending' ? 'default' : 'outline'}>
                <Link
                  href={adminPaths.verificationRequest(request.id)}
                  aria-label={t('reviewBusiness', { business: request.businessName })}
                >
                  {t('review')}
                </Link>
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
