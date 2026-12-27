'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { useTranslations } from 'next-intl';
import { AuditExportButton } from '@/features/company/audit/audit-export-button';

/**
 * What can be downloaded right now, and what happens on closure: the full business archive is
 * produced by the organizations module's export job when the account closes (a designed-later
 * item tracked there), so this card does not promise an archive on demand.
 */
export function DataExportCard({
  orgSlug,
  canExportAudit,
}: {
  readonly orgSlug: string;
  readonly canExportAudit: boolean;
}) {
  const t = useTranslations('dashboard.company.settings.export');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {canExportAudit ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium">{t('audit')}</p>
              <p className="text-sm text-muted-foreground">{t('auditHint')}</p>
            </div>
            <AuditExportButton orgSlug={orgSlug} />
          </div>
        ) : null}
        <p className="text-sm text-muted-foreground">{t('archive')}</p>
      </CardContent>
    </Card>
  );
}
