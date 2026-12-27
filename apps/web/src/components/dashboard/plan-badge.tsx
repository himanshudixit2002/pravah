import { type SubscriptionViewDto } from '@pravah/billing-plans';
import { Badge } from '@pravah/ui-web/components/badge';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { formatDate } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';

/**
 * The current plan in the topbar, with the trial end or a payment warning when relevant. Links to
 * the billing page for members who manage billing; plain text for everyone else.
 */
export async function PlanBadge({
  orgSlug,
  view,
  timeZone,
  linkToBilling,
}: {
  readonly orgSlug: string;
  readonly view: SubscriptionViewDto | null;
  readonly timeZone: string;
  readonly linkToBilling: boolean;
}) {
  if (!view) return null;
  const [t, locale] = await Promise.all([getTranslations('dashboard.shell.plan'), getLocale()]);
  const { subscription, plan } = view;
  const detail =
    subscription.status === 'past_due'
      ? t('pastDue')
      : subscription.status === 'trialing' && subscription.trialEndsAt
        ? t('trial', { date: formatDate(subscription.trialEndsAt, { locale, timeZone }) })
        : null;
  const badge = (
    <Badge
      variant={subscription.status === 'past_due' ? 'warning' : 'accent'}
      className="max-w-48 gap-1.5 truncate"
      title={t('label')}
    >
      <span className="font-semibold">{t('badge', { plan: plan.name })}</span>
      {detail ? <span className="hidden font-normal md:inline">· {detail}</span> : null}
    </Badge>
  );
  if (!linkToBilling) return badge;
  return (
    <Link
      href={`${dashboardBase(orgSlug)}/billing` as Route}
      className="hidden rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
    >
      {badge}
    </Link>
  );
}
