'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { VoucherCard } from '@pravah/ui-web/motion/voucher-card';
import { Award, Gift, Percent, Scissors, Sparkles, Star, Ticket, TrendingUp, Truck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { basisPointsToMultiplier, basisPointsToPercent } from '@/features/rewards/shared/format';
import { findCondition, type BuilderCatalog } from '../model/catalog';
import { previewRules, voucherTierOf, type ConditionSummary, type RewardPreview } from '../model/preview';
import { type RulesModel } from '../model/tree';
import { type BuilderText } from './use-builder-text';

export interface PreviewPanelProps {
  readonly model: RulesModel;
  readonly catalog: BuilderCatalog;
  readonly text: BuilderText;
  readonly businessName: string;
  readonly campaignName: string;
  readonly currency: string;
  readonly perCustomerLimit: string;
  readonly hasTerms: boolean;
}

function Tile({ icon, children, tone }: { readonly icon: ReactNode; readonly children: ReactNode; readonly tone: 'coupon' | 'reward' }) {
  return (
    <div
      className={
        tone === 'coupon'
          ? 'flex items-center gap-3 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 p-3'
          : 'flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs'
      }
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-background text-primary" aria-hidden="true">
        {icon}
      </span>
      <span className="text-sm font-medium">{children}</span>
    </div>
  );
}

function RewardView({ reward, text, businessName }: { readonly reward: RewardPreview; readonly text: BuilderText; readonly businessName: string }) {
  const t = useTranslations('dashboard.growth.builder.preview');
  const money = (amount: { amount: string } | null) => (amount ? text.money(amount.amount) : t('amountMissing'));
  switch (reward.kind) {
    case 'voucher':
      return (
        <VoucherCard
          tier={voucherTierOf(reward.tierKey)}
          title={reward.value ? t('voucherValue', { amount: money(reward.value) }) : t('giftVoucher')}
          issuer={businessName}
          subtitle={
            reward.withGift && reward.value
              ? t('voucherWithGift', { days: reward.validDays })
              : t('voucherValidity', { days: reward.validDays })
          }
          labels={{
            flipToBack: t('flipToBack'),
            flipToFront: t('flipToFront'),
            expires: t('expires'),
            status: { active: t('status.active'), claimed: t('status.claimed'), redeemed: t('status.redeemed'), expired: t('status.expired'), locked: t('status.locked') },
          }}
          back={<p className="text-sm">{t('voucherBack')}</p>}
        />
      );
    case 'percent_off':
      return (
        <Tile tone="coupon" icon={<Percent className="size-4" />}>
          {reward.basisPoints === null
            ? t('amountMissing')
            : reward.cap
              ? t('percentOffCapped', { percent: basisPointsToPercent(reward.basisPoints), cap: money(reward.cap) })
              : t('percentOff', { percent: basisPointsToPercent(reward.basisPoints) })}
          {reward.scoped ? <span className="block text-xs text-muted-foreground">{t('onSelectedItems')}</span> : null}
        </Tile>
      );
    case 'flat_off':
      return (
        <Tile tone="coupon" icon={<Scissors className="size-4" />}>
          {t('flatOff', { amount: money(reward.amount) })}
          {reward.scoped ? <span className="block text-xs text-muted-foreground">{t('onSelectedItems')}</span> : null}
        </Tile>
      );
    case 'free_item':
      return <Tile tone="coupon" icon={<Gift className="size-4" />}>{t('freeItem', { quantity: reward.quantity })}</Tile>;
    case 'buy_x_get_y':
      return (
        <Tile tone="coupon" icon={<Gift className="size-4" />}>
          {reward.discountBasisPoints >= 10_000
            ? t('buyGetFree', { buy: reward.buy ?? 0, get: reward.get ?? 0 })
            : t('buyGetDiscount', {
                buy: reward.buy ?? 0,
                get: reward.get ?? 0,
                percent: basisPointsToPercent(reward.discountBasisPoints),
              })}
        </Tile>
      );
    case 'free_delivery':
      return <Tile tone="coupon" icon={<Truck className="size-4" />}>{t('freeDelivery')}</Tile>;
    case 'draw_entries':
      return (
        <Tile tone="reward" icon={<Ticket className="size-4" />}>
          {reward.perAmount
            ? t('entriesPerAmount', { amount: money(reward.perAmount) })
            : t('entries', { count: reward.entries ?? 0 })}
          {reward.maxEntries !== null ? (
            <span className="block text-xs text-muted-foreground">{t('entriesMax', { count: reward.maxEntries })}</span>
          ) : null}
        </Tile>
      );
    case 'points':
      return (
        <Tile tone="reward" icon={<Star className="size-4" />}>
          {reward.perAmount
            ? t('pointsPerAmount', { points: reward.pointsPerStep, amount: money(reward.perAmount) })
            : t('points', { count: reward.points ?? 0 })}
        </Tile>
      );
    case 'points_multiplier':
      return (
        <Tile tone="reward" icon={<TrendingUp className="size-4" />}>
          {reward.basisPoints === null ? t('amountMissing') : t('multiplier', { value: basisPointsToMultiplier(reward.basisPoints) })}
        </Tile>
      );
    case 'instant_win':
      return (
        <Tile tone="reward" icon={<Sparkles className="size-4" />}>
          {reward.game === 'spin_wheel' ? t('spins', { count: reward.plays }) : t('scratchCards', { count: reward.plays })}
        </Tile>
      );
    case 'tier_upgrade':
      return <Tile tone="reward" icon={<Award className="size-4" />}>{t('tierUpgrade', { tier: reward.tierKey ?? '' })}</Tile>;
    case 'custom':
      return <Tile tone="reward" icon={<Gift className="size-4" />}>{t('customReward', { type: text.actionLabel(reward.type) })}</Tile>;
  }
}

function ConditionLines({ summary, catalog, text }: { readonly summary: ConditionSummary; readonly catalog: BuilderCatalog; readonly text: BuilderText }) {
  const t = useTranslations('dashboard.growth.builder.preview');
  if (summary.kind === 'leaf') {
    const entry = findCondition(catalog, summary.type);
    const parts = entry ? text.summary(summary.type, entry.params, summary.params) : [];
    return (
      <li>
        <span className="font-medium">{text.conditionLabel(summary.type)}</span>
        {parts.length > 0 ? <span className="text-muted-foreground">: {parts.join(', ')}</span> : null}
      </li>
    );
  }
  if (summary.kind === 'not') {
    return (
      <li>
        <span className="font-medium">{t('except')}</span>
        {summary.item ? (
          <ul className="ml-4 list-disc">
            <ConditionLines summary={summary.item} catalog={catalog} text={text} />
          </ul>
        ) : null}
      </li>
    );
  }
  return (
    <li>
      <span className="text-muted-foreground">{t(summary.combinator === 'all' ? 'allOf' : 'anyOf')}</span>
      <ul className="ml-4 list-disc">
        {summary.items.map((item, index) => (
          <ConditionLines key={index} summary={item} catalog={catalog} text={text} />
        ))}
      </ul>
    </li>
  );
}

/**
 * "What the customer sees": the campaign as a customer would meet it, rule by rule, with the
 * design system's voucher card, coupon tiles, draw tickets and points, updated on every edit.
 */
export function PreviewPanel({
  model,
  catalog,
  text,
  businessName,
  campaignName,
  currency,
  perCustomerLimit,
  hasTerms,
}: PreviewPanelProps) {
  const t = useTranslations('dashboard.growth.builder.preview');
  const rules = previewRules(model, currency);
  return (
    <div className="space-y-4" aria-live="polite">
      <header className="rounded-2xl bg-linear-to-br from-primary/15 via-accent/10 to-transparent p-4">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{businessName}</p>
        <h3 className="font-display text-xl font-semibold">{campaignName.trim() === '' ? t('untitled') : campaignName}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {perCustomerLimit !== '' ? <Badge variant="outline">{t('perCustomer', { count: Number(perCustomerLimit) })}</Badge> : null}
          {hasTerms ? <Badge variant="outline">{t('termsApply')}</Badge> : null}
        </div>
      </header>
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ol className="space-y-4">
          {rules.map((rule) => (
            <li key={rule.ruleBlockId} className="space-y-3 rounded-2xl border p-3">
              <h4 className="font-medium">{rule.name.trim() === '' ? t('untitledRule') : rule.name}</h4>
              {rule.when ? (
                <ul className="text-sm">
                  <ConditionLines summary={rule.when} catalog={catalog} text={text} />
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t('noCondition')}</p>
              )}
              {rule.rewards.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noReward')}</p>
              ) : (
                <div className="grid gap-3">
                  {rule.rewards.map((reward, index) => (
                    <RewardView key={index} reward={reward} text={text} businessName={businessName} />
                  ))}
                </div>
              )}
              {rule.stopProcessing ? <p className="text-xs text-muted-foreground">{t('stops')}</p> : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
