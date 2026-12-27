import { Badge, type BadgeProps } from '@pravah/ui-web/components/badge';
import { useTranslations } from 'next-intl';
import { type InvoiceStatus } from '../model/types';

/** The chip colour per invoice status: money still due is warm, settled is green, void muted. */
export const INVOICE_STATUS_VARIANT: Record<InvoiceStatus, NonNullable<BadgeProps['variant']>> = {
  draft: 'secondary',
  issued: 'info',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'destructive',
  void: 'outline',
};

export function InvoiceStatusBadge({
  status,
  isProforma = false,
}: {
  readonly status: InvoiceStatus;
  readonly isProforma?: boolean;
}) {
  const t = useTranslations('dashboard.sales.invoices.status');
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={INVOICE_STATUS_VARIANT[status]} dot>
        {t(status)}
      </Badge>
      {isProforma ? (
        <Badge variant="outline" size="sm">
          {t('proforma')}
        </Badge>
      ) : null}
    </span>
  );
}
