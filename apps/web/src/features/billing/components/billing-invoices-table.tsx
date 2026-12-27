import { type BillingInvoiceDto } from '@pravah/billing-plans';
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web';
import { ReceiptText } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { MoneyText } from '@/components/money-text';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { formatDate } from '@/i18n/format';

const STATUS_VARIANT = {
  draft: 'secondary',
  due: 'warning',
  paid: 'success',
  void: 'outline',
} as const;

/**
 * What the business paid (or owes) the platform: number, period, kind, total with GST, status and
 * the due or paid date. Settlement arrives from the payments module (`PaymentCaptured`).
 */
export async function BillingInvoicesTable({
  invoices,
  timeZone,
}: {
  readonly invoices: readonly BillingInvoiceDto[];
  readonly timeZone: string;
}) {
  const [t, locale] = await Promise.all([
    getTranslations('dashboard.company.billing.invoices'),
    getLocale(),
  ]);
  if (invoices.length === 0) {
    return (
      <EmptyPageState
        icon={<ReceiptText />}
        title={t('emptyTitle')}
        description={t('emptyDescription')}
        className="py-6 sm:py-8"
      />
    );
  }
  const date = (value: string) => formatDate(value, { locale, timeZone });
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('number')}</TableHead>
            <TableHead className="hidden md:table-cell">{t('period')}</TableHead>
            <TableHead className="hidden sm:table-cell">{t('kind')}</TableHead>
            <TableHead className="text-right">{t('total')}</TableHead>
            <TableHead>{t('status')}</TableHead>
            <TableHead className="hidden lg:table-cell">{t('date')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell className="font-mono text-sm">{invoice.number}</TableCell>
              <TableCell className="hidden text-muted-foreground md:table-cell">
                {t('periodRange', { from: date(invoice.periodStart), to: date(invoice.periodEnd) })}
              </TableCell>
              <TableCell className="hidden sm:table-cell">{t(`kinds.${invoice.kind}`)}</TableCell>
              <TableCell className="text-right">
                <MoneyText value={invoice.total} />
              </TableCell>
              <TableCell>
                <Badge variant={STATUS_VARIANT[invoice.status]}>{t(`statuses.${invoice.status}`)}</Badge>
              </TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">
                {invoice.paidAt
                  ? t('paidOn', { date: date(invoice.paidAt) })
                  : t('dueOn', { date: date(invoice.dueAt) })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
