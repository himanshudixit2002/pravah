import { type BusinessSummaryDto, type ModerationCaseDto } from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';
import { formatDate, formatDateTime } from '@/i18n/format';
import { loadAdminScope } from '../server/scope';
import { CopyButton } from '../shared/copy-button';
import { adminPaths, storefrontPath } from '../shared/paths';
import { StatusBadge } from '../shared/status-badge';
import { CaseDecision } from './case-decision';

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid gap-1 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/**
 * One report in the drawer: what was reported and why, the business it belongs to (with its
 * public storefront), and the decision form while the report is open. The business is read
 * alongside; if it cannot be loaded the report still shows.
 */
export async function CaseDetail({ report }: { readonly report: ModerationCaseDto }) {
  const [{ platformAdmin, ctx }, t, locale] = await Promise.all([
    loadAdminScope(),
    getTranslations('admin.moderation'),
    getLocale(),
  ]);
  const detail = await platformAdmin.queries.getBusinessDetail.execute(
    { organizationId: report.organizationId },
    ctx,
  );
  const business: BusinessSummaryDto | null = detail.ok ? detail.value.business : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{t(`subject.${report.subjectType}`)}</Badge>
        <StatusBadge kind="moderation" status={report.status} size="md" />
      </div>
      <dl className="grid gap-4">
        <Fact label={t('case.reason')}>{t(`reasons.${report.reason}`)}</Fact>
        <Fact label={t('case.details')}>
          <p className="whitespace-pre-line">{report.details ?? t('case.noDetails')}</p>
        </Fact>
        <Fact label={t('case.contentId')}>
          <span className="inline-flex items-center gap-1 font-mono text-xs">
            {report.subjectId}
            <CopyButton value={report.subjectId} />
          </span>
        </Fact>
        <Fact label={t('case.business')}>
          {business ? (
            <span className="grid gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <Link
                  href={adminPaths.business(business.id)}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {business.displayName}
                </Link>
                <StatusBadge kind="business" status={business.status} />
              </span>
              <Link
                href={storefrontPath(business.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
              >
                {t('case.openPublic')}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </Link>
            </span>
          ) : (
            <span className="text-muted-foreground">{t('case.businessFailed')}</span>
          )}
        </Fact>
      </dl>
      <p className="text-sm text-muted-foreground">
        {t('case.reported', { date: formatDateTime(report.createdAt, { locale }) })}
        {report.status === 'open' ? (
          <>
            {' · '}
            {t('case.openReports', { count: report.openReportsForSubject })}
          </>
        ) : null}
      </p>

      {report.status === 'open' ? (
        <section className="grid gap-3" aria-label={t('decision.title')}>
          <h3 className="text-sm font-semibold">{t('decision.title')}</h3>
          <CaseDecision caseId={report.id} />
        </section>
      ) : (
        <section className="grid gap-1 rounded-lg border border-border p-3 text-sm">
          {report.decidedAt ? (
            <p>{t('case.decided', { date: formatDate(report.decidedAt, { locale }) })}</p>
          ) : null}
          {report.decision ? (
            <p>{t('case.decision', { decision: t(`actions.${report.decision}`) })}</p>
          ) : null}
          {report.decisionNote ? (
            <p className="text-muted-foreground">
              {t('case.decisionNote', { note: report.decisionNote })}
            </p>
          ) : null}
        </section>
      )}
    </>
  );
}
