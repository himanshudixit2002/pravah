'use client';

import { type UpgradePromptDto } from '@pravah/billing-plans';
import { Money } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Check, Sparkles } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { formatNumber } from '@/i18n/format';
import { dashboardBase } from '@/navigation/dashboard';

export interface UpgradeOffer {
  readonly prompt: UpgradePromptDto | null;
}

export interface UpgradeDialogProps {
  readonly orgSlug: string;
  /** The offer to show; `null` closes the dialog. */
  readonly offer: UpgradeOffer | null;
  readonly onClose: () => void;
}

function billingHref(orgSlug: string, planCode?: string): Route {
  const query = planCode ? `?${new URLSearchParams({ plan: planCode }).toString()}` : '';
  return `${dashboardBase(orgSlug)}/billing${query}` as Route;
}

/**
 * The upgrade prompt shown the moment the plan blocks a growth action (a second active campaign on
 * Starter, a lucky-draw action on Growth...): the cheapest plan that unlocks it, what it adds, its
 * price and what is due today, with the way to the billing page one click away.
 */
export function UpgradeDialog({ orgSlug, offer, onClose }: UpgradeDialogProps) {
  const t = useTranslations('dashboard.upgrade');
  const tFeatures = useTranslations('dashboard.features');
  const tLimits = useTranslations('dashboard.limits');
  const locale = useLocale();
  const prompt = offer?.prompt ?? null;
  const plan = prompt?.recommendedPlan.name ?? '';
  const limits = prompt
    ? (Object.entries(prompt.raisedLimits) as [keyof typeof prompt.raisedLimits, number | null][])
    : [];
  return (
    <Dialog open={offer !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-accent/15">
            <Sparkles aria-hidden="true" className="size-5 text-accent" />
          </div>
          <DialogTitle>{prompt ? t('title', { plan }) : t('noneTitle')}</DialogTitle>
          <DialogDescription>
            {prompt ? t('description', { plan }) : t('noneDescription')}
          </DialogDescription>
        </DialogHeader>
        {prompt ? (
          <div className="space-y-4">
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
              {t('price', {
                amount: Money.fromJSON(prompt.recommendedPlan.priceMonth).format({
                  locale,
                  trimZeroFraction: true,
                }),
              })}
            </p>
            {prompt.proration ? (
              <p className="text-sm text-muted-foreground">
                {t('dueNow', { amount: Money.fromJSON(prompt.proration.net).format({ locale }) })}
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" asChild>
            <Link href={billingHref(orgSlug)}>{t('compare')}</Link>
          </Button>
          {prompt ? (
            <Button asChild>
              <Link href={billingHref(orgSlug, prompt.recommendedPlan.code)}>
                {t('cta', { plan })}
              </Link>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
