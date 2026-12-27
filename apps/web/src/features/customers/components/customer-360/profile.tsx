import { type Customer360Dto } from '@pravah/customers';
import { badgeVariants } from '@pravah/ui-web/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { StatCard } from '@pravah/ui-web/components/stat-card';
import { Check, Minus } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { MoneyText } from '@/components/money-text';
import { customerRoutes } from '@/features/sales/common/routes';

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function YesNo({ value, label }: { readonly value: boolean; readonly label: string }) {
  const Icon = value ? Check : Minus;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon aria-hidden="true" className={value ? 'size-4 text-success' : 'size-4 text-muted-foreground'} />
      {label}
    </span>
  );
}

/** Visits, lifetime value, outstanding and last purchase, from the customers stats read model. */
export function CustomerStatsStrip({
  stats,
  timeZone,
}: {
  readonly stats: Customer360Dto['stats'];
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.customers.profile.stats');
  const format = useFormatter();
  const hasOutstanding = BigInt(stats.outstanding.amount) > 0n;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label={t('visits')} value={format.number(stats.visitCount)} />
      <StatCard label={t('lifetimeSpend')} value={<MoneyText value={stats.lifetimeSpend} />} />
      <StatCard
        label={t('outstanding')}
        value={
          <MoneyText
            value={stats.outstanding}
            {...(hasOutstanding ? { className: 'text-warning' } : {})}
          />
        }
      />
      <StatCard
        label={t('lastPurchase')}
        value={
          stats.lastPurchaseAt
            ? format.dateTime(new Date(stats.lastPurchaseAt), { dateStyle: 'medium', timeZone })
            : t('never')
        }
      />
    </div>
  );
}

/** Contacts, GSTIN, birthday, source, link state, consent and segment memberships. */
export function CustomerProfileCard({
  orgSlug,
  profile,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly profile: Customer360Dto;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.customers.profile');
  const format = useFormatter();
  const { customer, segments } = profile;
  const date = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: 'medium', timeZone });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('details')}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y divide-border">
          <Row label={t('phone')}>{customer.phone ?? '—'}</Row>
          <Row label={t('email')}>{customer.email ?? '—'}</Row>
          <Row label={t('gstin')}>
            {customer.gstin ? <span className="font-mono">{customer.gstin}</span> : '—'}
          </Row>
          <Row label={t('birthday')}>
            {customer.birthday ? format.dateTime(new Date(`${customer.birthday}T00:00:00`), { day: 'numeric', month: 'long' }) : '—'}
          </Row>
          <Row label={t('source')}>{t(`sources.${customer.source}`)}</Row>
          <Row label={t('link')}>
            {customer.linked && customer.linkedAt
              ? t('linkedSince', { date: date(customer.linkedAt) })
              : t('notLinked')}
          </Row>
          <Row label={t('consent')}>
            <span className="flex flex-col gap-1">
              <YesNo value={customer.consent.marketing} label={t('consentMarketing')} />
              <YesNo value={customer.consent.whatsapp} label={t('consentWhatsapp')} />
            </span>
          </Row>
          <Row label={t('segments')}>
            {segments.length === 0 ? (
              <span className="text-muted-foreground">{t('noSegments')}</span>
            ) : (
              <span className="flex flex-wrap gap-1">
                {segments.map((segment) => (
                  <Link
                    key={segment.id}
                    href={customerRoutes.customersInSegment(orgSlug, segment.id)}
                    className={badgeVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    {segment.name}
                  </Link>
                ))}
              </span>
            )}
          </Row>
          <Row label={t('added')}>{date(customer.createdAt)}</Row>
        </dl>
      </CardContent>
    </Card>
  );
}
