import { SUBSCRIPTION_STATUSES, type PlanDto, type SubscriptionStatus } from '@pravah/billing-plans';
import { LIMIT_KEYS, type LimitKey } from '@pravah/kernel';
import { type BusinessDetailDto } from '@pravah/platform-admin';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Progress } from '@pravah/ui-web/components/progress';
import { Timeline } from '@pravah/ui-web/components/timeline';
import { BadgeCheck, ExternalLink, Flag, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { formatDate, formatNumber } from '@/i18n/format';
import { CopyButton } from '../shared/copy-button';
import { DateText } from '../shared/date-text';
import { adminPaths, storefrontPath } from '../shared/paths';
import { StatusBadge } from '../shared/status-badge';
import { BusinessActions } from './business-actions';

function isLimitKey(key: string): key is LimitKey {
  return (LIMIT_KEYS as readonly string[]).includes(key);
}

function isSubscriptionStatus(status: string): status is SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(status);
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="grid gap-3" aria-label={title}>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_1fr] gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  );
}

/**
 * The detail drawer of one business: who it is, its plan and usage, its verification history,
 * open trust-and-safety items, recent admin actions and the account actions (plan change,
 * suspend or reactivate, view as owner).
 */
export function BusinessDetail({
  detail,
  plans,
}: {
  readonly detail: BusinessDetailDto;
  readonly plans: readonly PlanDto[];
}) {
  const t = useTranslations('admin.businesses.drawer');
  const tLimits = useTranslations('dashboard.limits');
  const tStatus = useTranslations('admin.status.verification');
  const tCommon = useTranslations('admin.common');
  const locale = useLocale();
  const { business, plan } = detail;
  const planName = plans.find((p) => p.code === business.planCode)?.name ?? business.planCode;
  const count = (value: number) => formatNumber(value, { locale });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge kind="business" status={business.status} size="md" />
        {business.verifiedAt ? (
          <Badge variant="info" icon={<BadgeCheck aria-hidden="true" />}>
            {tStatus('approved')}
          </Badge>
        ) : null}
        <Badge variant="outline">{planName}</Badge>
      </div>

      <BusinessActions
        business={{
          id: business.id,
          displayName: business.displayName,
          status: business.status,
          planCode: business.planCode,
        }}
        currentCycle={plan?.billingCycle === 'year' ? 'year' : plan ? 'month' : null}
        planOptions={plans.map((p) => ({ value: p.code, label: p.name }))}
      />

      <Section title={t('sections.overview')}>
        <dl className="grid gap-2">
          <Fact label={t('slug')}>
            <span className="inline-flex items-center gap-1">
              <Link
                href={storefrontPath(business.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-primary underline-offset-4 hover:underline"
              >
                /{business.slug}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </Link>
            </span>
          </Fact>
          <Fact label={t('legalName')}>{business.legalName}</Fact>
          <Fact label={t('gstin')}>
            {business.gstin ? <span className="font-mono">{business.gstin}</span> : '—'}
          </Fact>
          <Fact label={t('type')}>{business.businessType}</Fact>
          <Fact label={t('categories')}>
            {business.categoryKeys.length > 0 ? business.categoryKeys.join(', ') : '—'}
          </Fact>
          <Fact label={t('owner')}>
            <span className="grid">
              <span>{business.ownerName ?? '—'}</span>
              {business.ownerEmail ? (
                <span className="text-muted-foreground">{business.ownerEmail}</span>
              ) : null}
              {business.ownerPhone ? (
                <span className="text-muted-foreground">{business.ownerPhone}</span>
              ) : null}
            </span>
          </Fact>
          <Fact label={t('members')}>{count(business.memberCount)}</Fact>
          <Fact label={t('branches')}>{count(detail.branchCount)}</Fact>
          {detail.suspendedMemberCount > 0 ? (
            <Fact label={t('suspendedMembers')}>{count(detail.suspendedMemberCount)}</Fact>
          ) : null}
          <Fact label={t('joined')}>
            <DateText value={business.createdAt} format="short" />
          </Fact>
          <Fact label={tCommon('id')}>
            <span className="inline-flex items-center gap-1 font-mono text-xs">
              {business.id}
              <CopyButton value={business.id} />
            </span>
          </Fact>
        </dl>
        {detail.suspensionReason ? (
          <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            {t('suspensionReason', { reason: detail.suspensionReason })}
          </p>
        ) : null}
        {detail.closureRequestedAt ? (
          <p className="rounded-lg border border-border bg-muted p-3 text-sm">
            {t('closureRequested', {
              date: formatDate(detail.closureRequestedAt, { locale }),
            })}
          </p>
        ) : null}
      </Section>

      <Section title={t('sections.plan')}>
        {plan ? (
          <dl className="grid gap-2">
            <Fact label={t('planCode')}>{planName}</Fact>
            <Fact label={t('planStatus')}>
              {isSubscriptionStatus(plan.status) ? t(`subscription.${plan.status}`) : plan.status}
            </Fact>
            <Fact label={t('billingCycle')}>
              {plan.billingCycle === 'year' ? t('cycle.year') : t('cycle.month')}
            </Fact>
            <Fact label={t('periodEnds')}>
              <DateText value={plan.currentPeriodEnd} format="short" />
            </Fact>
            {plan.trialEndsAt ? (
              <Fact label={t('trialEnds')}>
                <DateText value={plan.trialEndsAt} format="short" />
              </Fact>
            ) : null}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noPlan')}</p>
        )}
        {plan?.overrideReason ? (
          <p className="text-sm text-muted-foreground">
            {t('overrideReason', { reason: plan.overrideReason })}
          </p>
        ) : null}
        {detail.usage.length > 0 ? (
          <ul className="grid gap-3">
            {detail.usage.map((meter) => {
              const label = isLimitKey(meter.key) ? tLimits(meter.key) : meter.key;
              return (
                <li key={meter.key}>
                  {meter.limit === null ? (
                    <div className="flex items-center justify-between text-sm">
                      <span>{label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {t('usageUnlimited', { used: count(meter.used) })}
                      </span>
                    </div>
                  ) : (
                    <Progress
                      label={t('usageMeter', {
                        limit: label,
                        used: count(meter.used),
                        max: count(meter.limit),
                      })}
                      value={Math.min(meter.used, meter.limit)}
                      max={Math.max(meter.limit, 1)}
                      tone={meter.remaining === 0 ? 'destructive' : 'primary'}
                      size="sm"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noUsage')}</p>
        )}
      </Section>

      <Section title={t('sections.verification')}>
        {detail.verifications.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noVerifications')}</p>
        ) : (
          <ul className="grid gap-2">
            {detail.verifications.map((request) => (
              <li
                key={request.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="verification" status={request.status} />
                  <DateText value={request.createdAt} format="short" />
                </span>
                <Button asChild variant="link" size="sm">
                  <Link href={adminPaths.verificationRequest(request.id)}>{t('reviewRequest')}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('sections.trust')}>
        <ul className="grid gap-2 text-sm">
          <li>
            <Link
              href={adminPaths.moderation({ org: business.id })}
              className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
            >
              <Flag aria-hidden="true" className="size-4" />
              {t('openReports', { count: detail.openModerationCases })}
            </Link>
          </li>
          <li>
            <Link
              href={adminPaths.fraud({ org: business.id })}
              className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
            >
              <ShieldAlert aria-hidden="true" className="size-4" />
              {t('openSignals', { count: detail.openRiskSignals })}
            </Link>
          </li>
        </ul>
      </Section>

      <Section title={t('sections.activity')}>
        {detail.recentActions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noActions')}</p>
        ) : (
          <Timeline
            items={detail.recentActions.map((action) => ({
              id: action.id,
              title: <span className="font-mono text-xs">{action.action}</span>,
              time: <DateText value={action.at} />,
              description: actionSummary(action.details),
            }))}
          />
        )}
      </Section>
    </>
  );
}

/** The reason an admin gave, when the action recorded one. */
function actionSummary(details: Readonly<Record<string, unknown>>): string | undefined {
  const reason = details.reason ?? details.note;
  return typeof reason === 'string' && reason.length > 0 ? reason : undefined;
}
