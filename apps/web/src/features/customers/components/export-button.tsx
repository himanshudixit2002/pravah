'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { downloadText } from '@/features/sales/common/download';
import { useActionRunner } from '@/features/sales/common/use-action';
import { type CustomerListParams } from '../model/list-params';
import { exportCustomersAction } from '../server/actions';

/**
 * Exports the customers matching the list's filters as CSV (`customer.export`). Free text is made
 * spreadsheet-safe by the module, so the file opens without running formulas.
 */
export function ExportCustomersButton({
  orgSlug,
  params,
}: {
  readonly orgSlug: string;
  readonly params: CustomerListParams;
}) {
  const t = useTranslations('dashboard.customers.list');
  const { pending, run } = useActionRunner();
  const exportNow = () =>
    run(
      () =>
        exportCustomersAction({
          orgSlug,
          filters: {
            ...(params.q ? { search: params.q } : {}),
            ...(params.tag ? { tags: [params.tag] } : {}),
            ...(params.type ? { isB2b: params.type === 'b2b' } : {}),
            ...(params.linked ? { linked: params.linked === 'linked' } : {}),
          },
        }),
      {
        success: (data) => t('exported', { count: data.count }),
        onSuccess: (data) =>
          downloadText(data.csv, `customers-${data.generatedAt.slice(0, 10)}.csv`),
      },
    );
  return (
    <Button variant="outline" leadingIcon={<Download />} loading={pending} onClick={exportNow}>
      {t('export')}
    </Button>
  );
}
