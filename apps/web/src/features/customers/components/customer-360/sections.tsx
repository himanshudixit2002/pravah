import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Progress } from '@pravah/ui-web/components/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { FileText, Plus, ScrollText } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { MoneyText } from '@/components/money-text';
import { ModulePendingState } from '@/features/sales/common/module-pending';
import { type Loaded } from '@/features/sales/common/pending';
import { salesRoutes } from '@/features/sales/common/routes';
import { InvoiceStatusBadge } from '@/features/sales/components/invoice-status-badge';
import { type InvoiceSummaryView, type PageView } from '@/features/sales/model/types';
import { type LoyaltySummaryView, type RewardGrantView } from '../../server/insights-gateway';

/** The customer's latest invoices (sales), with a link to start a new one for them. */
export function PurchasesCard({
  orgSlug,
  customerId,
  purchases,
  canCreateInvoice,
  statementHref,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly purchases: Loaded<PageView<InvoiceSummaryView>>;
  readonly canCreateInvoice: boolean;
  /** The customer's ledger statement in accounting, when the member may read the ledger. */
  readonly statementHref: Route | null;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.customers.purchases');
  const format = useFormatter();
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{t('title')}</CardTitle>
        <div className="flex flex-wrap gap-2">
          {statementHref ? (
            <Button asChild size="sm" variant="ghost" leadingIcon={<ScrollText />}>
              <Link href={statementHref}>{t('statement')}</Link>
            </Button>
          ) : null}
          {canCreateInvoice ? (
            <Button asChild size="sm" variant="outline" leadingIcon={<Plus />}>
              <Link href={salesRoutes.newInvoiceFor(orgSlug, customerId)}>{t('newInvoice')}</Link>
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {purchases.status === 'pending' ? (
          <ModulePendingState module={purchases.module} section={t('title')} size="sm" />
        ) : purchases.value.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('number')}</TableHead>
                <TableHead className="hidden sm:table-cell">{t('date')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead className="text-right">{t('total')}</TableHead>
                <TableHead className="hidden text-right md:table-cell">{t('outstanding')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {purchases.value.items.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell>
                    <Link
                      href={salesRoutes.invoice(orgSlug, invoice.id)}
                      className="inline-flex items-center gap-1.5 font-medium hover:underline"
                    >
                      <FileText aria-hidden="true" className="size-3.5 text-muted-foreground" />
                      {invoice.number ?? t('draft')}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                    {format.dateTime(new Date(invoice.issuedAt ?? invoice.createdAt), {
                      dateStyle: 'medium',
                      timeZone,
                    })}
                  </TableCell>
                  <TableCell>
                    <InvoiceStatusBadge status={invoice.status} isProforma={invoice.isProforma} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={invoice.grandTotal} className="tabular-nums" />
                  </TableCell>
                  <TableCell className="hidden text-right md:table-cell">
                    <MoneyText value={invoice.outstanding} className="tabular-nums" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** Points balance, tier and progress (engagement). */
export function LoyaltyCard({ loyalty }: { readonly loyalty: Loaded<LoyaltySummaryView> }) {
  const t = useTranslations('dashboard.customers.loyalty');
  const format = useFormatter();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {loyalty.status === 'pending' ? (
          <ModulePendingState module={loyalty.module} section={t('title')} size="sm" />
        ) : !loyalty.value.programActive ? (
          <p className="text-sm text-muted-foreground">{t('noProgram')}</p>
        ) : (
          <div className="grid gap-3">
            <p className="text-2xl font-semibold tabular-nums">
              {t('points', { points: format.number(loyalty.value.balance) })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('worth')} <MoneyText value={loyalty.value.balanceValue} />
            </p>
            {loyalty.value.tierName ? (
              <p className="text-sm">{t('tier', { tier: loyalty.value.tierName })}</p>
            ) : null}
            {loyalty.value.nextTierName ? (
              <div className="grid gap-1">
                <Progress value={loyalty.value.progressBp / 100} aria-label={t('progress')} />
                <p className="text-xs text-muted-foreground">
                  {t('toNextTier', {
                    points: format.number(loyalty.value.pointsToNextTier),
                    tier: loyalty.value.nextTierName,
                  })}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Vouchers, coupons, draw entries and points the customer was granted (rewards). */
export function RewardsCard({
  rewards,
  timeZone,
}: {
  readonly rewards: Loaded<readonly RewardGrantView[]>;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.customers.rewards');
  const format = useFormatter();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {rewards.status === 'pending' ? (
          <ModulePendingState module={rewards.module} section={t('title')} size="sm" />
        ) : rewards.value.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {rewards.value.map((grant) => (
              <li key={grant.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  {grant.campaignName ?? t('campaign')} · {t(`types.${grant.rewardType}`)}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {format.dateTime(new Date(grant.grantedAt), { dateStyle: 'medium', timeZone })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
