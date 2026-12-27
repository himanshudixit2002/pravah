import { type SubscriptionViewDto } from '@pravah/billing-plans';
import { CalendarClock, CircleAlert, Hourglass } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';
import { formatDate } from '@/i18n/format';
import { cn } from '@/lib/cn';

function Banner({
  tone,
  icon,
  title,
  children,
}: {
  readonly tone: 'info' | 'warning' | 'destructive';
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div
      role={tone === 'destructive' ? 'alert' : 'status'}
      className={cn(
        'flex gap-3 rounded-xl border p-4 [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0',
        tone === 'info' && 'border-info/30 bg-info/5 [&_svg]:text-info',
        tone === 'warning' && 'border-warning/40 bg-warning/10 [&_svg]:text-warning',
        tone === 'destructive' && 'border-destructive/30 bg-destructive/5 [&_svg]:text-destructive',
      )}
    >
      {icon}
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

/**
 * The states that need the owner's attention, above everything else on the billing page: a
 * failed payment (with the grace deadline), a trial and what it converts to, a scheduled
 * downgrade, a cancellation at the period end.
 */
export async function BillingBanners({
  view,
  timeZone,
}: {
  readonly view: SubscriptionViewDto;
  readonly timeZone: string;
}) {
  const [t, locale] = await Promise.all([
    getTranslations('dashboard.company.billing.banners'),
    getLocale(),
  ]);
  const { subscription, plan, scheduledPlan } = view;
  const date = (value: string) => formatDate(value, { locale, timeZone });
  const banners: ReactNode[] = [];
  if (subscription.status === 'past_due') {
    banners.push(
      <Banner key="dunning" tone="destructive" icon={<CircleAlert aria-hidden="true" />} title={t('dunningTitle')}>
        {subscription.graceUntil
          ? t('dunningBody', { plan: plan.name, date: date(subscription.graceUntil) })
          : t('dunningBodyNoDate', { plan: plan.name })}
      </Banner>,
    );
  }
  if (subscription.status === 'trialing' && subscription.trialEndsAt) {
    banners.push(
      <Banner key="trial" tone="info" icon={<Hourglass aria-hidden="true" />} title={t('trialTitle', { plan: plan.name })}>
        {scheduledPlan
          ? t('trialBody', { date: date(subscription.trialEndsAt), next: scheduledPlan.name })
          : t('trialBodyNoNext', { date: date(subscription.trialEndsAt) })}
      </Banner>,
    );
  }
  if (subscription.status !== 'trialing' && scheduledPlan && subscription.scheduledAt) {
    banners.push(
      <Banner key="scheduled" tone="info" icon={<CalendarClock aria-hidden="true" />} title={t('scheduledTitle')}>
        {t('scheduledBody', { plan: scheduledPlan.name, date: date(subscription.scheduledAt) })}
      </Banner>,
    );
  }
  if (subscription.cancelAtPeriodEnd) {
    banners.push(
      <Banner key="cancel" tone="warning" icon={<CalendarClock aria-hidden="true" />} title={t('cancelTitle')}>
        {t('cancelBody', { plan: plan.name, date: date(subscription.currentPeriodEnd) })}
      </Banner>,
    );
  }
  if (banners.length === 0) return null;
  return <div className="grid gap-3">{banners}</div>;
}
