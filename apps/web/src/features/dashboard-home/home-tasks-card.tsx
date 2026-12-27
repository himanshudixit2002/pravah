import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pravah/ui-web';
import {
  CircleAlert,
  ClipboardCheck,
  Gauge,
  Hourglass,
  ListChecks,
  Mail,
  PackageX,
  Sparkles,
  TrendingDown,
  Truck,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { type ReactNode } from 'react';
import { formatDate, formatNumber } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';
import { type HomeTask } from './home-tasks';

/** Tasks and alerts: each one says what needs attention and links to where it is fixed. */
export async function HomeTasksCard({
  orgSlug,
  tasks,
  timeZone,
  canManageBilling,
}: {
  readonly orgSlug: string;
  readonly tasks: readonly HomeTask[];
  readonly timeZone: string;
  readonly canManageBilling: boolean;
}) {
  const [t, tLimits, locale] = await Promise.all([
    getTranslations('dashboard.home.tasks'),
    getTranslations('dashboard.limits'),
    getLocale(),
  ]);
  const base = dashboardBase(orgSlug);
  const billing = canManageBilling ? `${base}/billing` : null;
  const OPERATION_LINKS = {
    orders_to_confirm: 'orders',
    orders_to_fulfil: 'orders',
    claims_to_review: 'claims',
    low_stock: 'inventory',
    stock_out: 'inventory',
  } as const;
  const INSIGHT_LINKS = { sales_drop: 'reports', stock_out: 'inventory', unusual_refund_rate: 'reports' } as const;
  const describe = (task: HomeTask): { icon: ReactNode; text: string; href: string | null } => {
    switch (task.kind) {
      case 'operation':
        return {
          icon:
            task.task === 'claims_to_review' ? (
              <ClipboardCheck className="text-info" />
            ) : task.task === 'low_stock' || task.task === 'stock_out' ? (
              <PackageX className="text-warning" />
            ) : (
              <Truck className="text-info" />
            ),
          text: t(`operations.${task.task}`, { count: task.count }),
          href: `${base}/${OPERATION_LINKS[task.task]}`,
        };
      case 'insight':
        return {
          icon: <TrendingDown className={task.severity === 'critical' ? 'text-destructive' : 'text-warning'} />,
          text: t(`insights.${task.insight}`, {
            day: formatDate(`${task.day}T12:00:00Z`, { locale, timeZone }),
          }),
          href: `${base}/${INSIGHT_LINKS[task.insight]}`,
        };
      case 'payment_failed':
        return {
          icon: <CircleAlert className="text-destructive" />,
          text: task.graceUntil
            ? t('paymentFailed', { date: formatDate(task.graceUntil, { locale, timeZone }) })
            : t('paymentFailedNoDate'),
          href: billing,
        };
      case 'limit_reached':
        return { icon: <Gauge className="text-destructive" />, text: t('limitReached', { limit: tLimits(task.limit) }), href: billing };
      case 'limit_near':
        return {
          icon: <Gauge className="text-warning" />,
          text: t('limitNear', { limit: tLimits(task.limit), remaining: formatNumber(task.remaining, { locale }) }),
          href: billing,
        };
      case 'trial_ending':
        return {
          icon: <Hourglass className="text-info" />,
          text: t('trialEnding', { date: formatDate(task.endsAt, { locale, timeZone }) }),
          href: billing,
        };
      case 'onboarding_required':
        return { icon: <ListChecks className="text-warning" />, text: t('onboarding', { count: task.remaining }), href: `${base}/company` };
      case 'pending_invites':
        return { icon: <Mail className="text-info" />, text: t('invites', { count: task.count }), href: `${base}/team` };
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{tasks.length === 0 ? t('allClear') : t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles aria-hidden="true" className="size-4 text-success" />
            {t('nothing')}
          </p>
        ) : (
          <ul className="grid gap-2">
            {tasks.map((task, index) => {
              const { icon, text, href } = describe(task);
              const row = (
                <span className="flex items-start gap-3 text-sm [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
                  {icon}
                  <span>{text}</span>
                </span>
              );
              return (
                <li key={`${task.kind}-${index}`}>
                  {href ? (
                    <Link
                      href={href as Route}
                      className="block rounded-lg px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {row}
                    </Link>
                  ) : (
                    <div className="px-2 py-2">{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
