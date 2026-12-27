import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { formatDate, formatDateTime } from '@/i18n/format';
import { uuidParam } from '@/features/admin/model/filters';
import { adminPaths } from '@/features/admin/shared/paths';
import { StatusBadge } from '@/features/admin/shared/status-badge';
import { VerificationDecisionForm } from '@/features/admin/verification/decision-form';
import { DocumentViewer } from '@/features/admin/verification/document-viewer';
import { loadVerificationReview } from '@/features/admin/verification/load-verification';

type ReviewProps = PageProps<'/admin/verification/[requestId]'>;

async function requestIdOf(params: ReviewProps['params']): Promise<string> {
  const id = uuidParam((await params).requestId);
  if (!id) notFound();
  return id;
}

export async function generateMetadata({ params }: ReviewProps): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  await requestIdOf(params);
  return { title: t('verification') };
}

/**
 * `/admin/verification/[requestId]`: the documents of one request in a viewer, the business's
 * notes, and the decision (approve with an optional note, reject with a reason).
 */
export default async function AdminVerificationReviewPage({ params }: ReviewProps) {
  const requestId = await requestIdOf(params);
  const [{ request, documents }, t, tNav, locale] = await Promise.all([
    loadVerificationReview(requestId),
    getTranslations('admin.verification.detail'),
    getTranslations('nav.admin.items'),
    getLocale(),
  ]);
  const tDecision = await getTranslations('admin.verification.decision');
  return (
    <PageShell
      title={t('title', { business: request.businessName })}
      description={t('submitted', { date: formatDate(request.createdAt, { locale }) })}
      breadcrumbs={[
        { label: tNav('verification'), href: adminPaths.verification() },
        { label: request.businessName },
      ]}
      badge={<StatusBadge kind="verification" status={request.status} size="md" />}
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('documents')}</CardTitle>
          </CardHeader>
          <CardContent>
            <DocumentViewer documents={documents} />
          </CardContent>
        </Card>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('notes')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <p className="whitespace-pre-line">{request.notes ?? t('noNotes')}</p>
              <dl className="grid gap-1">
                <dt className="text-muted-foreground">{t('businessStatus')}</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="business" status={request.businessStatus} />
                  <Link
                    href={adminPaths.business(request.organizationId)}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    /{request.businessSlug}
                  </Link>
                </dd>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tDecision('title')}</CardTitle>
            </CardHeader>
            <CardContent>
              {request.status === 'pending' ? (
                <VerificationDecisionForm requestId={request.id} businessName={request.businessName} />
              ) : (
                <div className="grid gap-2 text-sm">
                  <StatusBadge kind="verification" status={request.status} size="md" />
                  {request.decidedAt ? (
                    <p className="text-muted-foreground">
                      {t('decidedOn', { date: formatDateTime(request.decidedAt, { locale }) })}
                    </p>
                  ) : null}
                  {request.reason ? (
                    <p>
                      {request.status === 'rejected'
                        ? t('decisionReason', { reason: request.reason })
                        : t('decisionNote', { note: request.reason })}
                    </p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
