import { type EntitlementTargetDto, type UpgradePromptDto } from '@pravah/billing-plans';
import { Money } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { Check, Sparkles } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { formatNumber } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';
import { tenantQuery } from '@/server/query';
import { EmptyPageState } from '@/components/states/empty-page-state';

/** Where the CTA goes: the billing page preselects the recommended plan. */
export function upgradeHref(orgSlug: string, planCode: string): string {
  return `${dashboardBase(orgSlug)}/billing?${new URLSearchParams({ plan: planCode }).toString()}`;
}

/**
 * The upgrade card for a prompt already loaded. Shows the cheapest public plan that unlocks the
 * target, what it adds, its price and what is due today (prorated).
 */
export async function UpgradePromptCard({
  orgSlug,
  prompt,
}: {
  readonly orgSlug: string;
  readonly prompt: UpgradePromptDto;
}) {
  const [t, tFeatures, tLimits, locale] = await Promise.all([
    getTranslations('dashboard.upgrade'),
    getTranslations('dashboard.features'),
    getTranslations('dashboard.limits'),
    getLocale(),
  ]);
  const plan = prompt.recommendedPlan.name;
  const price = Money.fromJSON(prompt.recommendedPlan.priceMonth).format({
    locale,
    trimZeroFraction: true,
  });
  const dueNow = prompt.proration ? Money.fromJSON(prompt.proration.net).format({ locale }) : null;
  const limits = Object.entries(prompt.raisedLimits) as [
    keyof typeof prompt.raisedLimits,
    number | null,
  ][];
  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-accent/15 text-accent-foreground">
          <Sparkles aria-hidden="true" className="size-5 text-accent" />
        </div>
        <CardTitle>{t('title', { plan })}</CardTitle>
        <CardDescription>{t('description', { plan })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {prompt.unlockedFeatures.length > 0 ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">{t('unlocks')}</h3>
            <ul className="space-y-1.5">
              {prompt.unlockedFeatures.map((feature) => (
                <li key={feature} className="flex items-start gap-2 text-sm">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                  {tFeatures(feature)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {limits.length > 0 ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">{t('raises')}</h3>
            <ul className="space-y-1.5">
              {limits.map(([key, value]) => (
                <li key={key} className="text-sm">
                  {t('limitValue', {
                    label: tLimits(key),
                    value: value === null ? t('unlimited') : formatNumber(value, { locale }),
                  })}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="font-display text-lg font-semibold tabular-nums">
          {t('price', { amount: price })}
        </p>
        {dueNow ? (
          <p className="text-sm text-muted-foreground">{t('dueNow', { amount: dueNow })}</p>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href={upgradeHref(orgSlug, prompt.recommendedPlan.code) as Route}>
            {t('cta', { plan })}
          </Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href={`${dashboardBase(orgSlug)}/billing` as Route}>{t('compare')}</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * Loads `GetUpgradePrompt` for a feature or limit the member just ran into and renders the card;
 * when no public plan unlocks it, says so instead of leaving a dead end.
 */
export async function UpgradePrompt({
  orgSlug,
  target,
}: {
  readonly orgSlug: string;
  readonly target: EntitlementTargetDto;
}) {
  const prompt = await tenantQuery(orgSlug, ({ container, ctx }) =>
    container.billing.getUpgradePrompt.execute(target, ctx),
  );
  if (prompt) return <UpgradePromptCard orgSlug={orgSlug} prompt={prompt} />;
  const t = await getTranslations('dashboard.upgrade');
  return (
    <EmptyPageState icon={<Sparkles />} title={t('noneTitle')} description={t('noneDescription')} />
  );
}
