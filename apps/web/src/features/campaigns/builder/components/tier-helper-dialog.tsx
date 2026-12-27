'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { CircleAlert, Plus, Trash } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  MAX_TIERS,
  starterTiers,
  validateTiers,
  type SpendTier,
  type TierIssue,
} from '../model/tiers';
import { type PickerOption } from './builder-options';

export interface TierHelperDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Tiers read from the current rules, when they are a tier ladder already. */
  readonly initialTiers: readonly SpendTier[] | null;
  readonly replacesRules: boolean;
  readonly prizes: readonly PickerOption[];
  readonly currency: string;
  readonly onApply: (tiers: readonly SpendTier[]) => void;
}

/** A tier key no other tier uses (`tier-4`...); keys become rule ids, so renaming never changes them. */
function freeKey(tiers: readonly SpendTier[]): string {
  const taken = new Set(tiers.map((tier) => tier.key));
  let n = tiers.length + 1;
  while (taken.has(`tier-${n}`)) n += 1;
  return `tier-${n}`;
}

/**
 * The tiered spend helper: Bronze / Silver / Gold style ladders by bill total, each with a voucher,
 * draw entries and an optional gift. Applying it writes one rule per tier (highest first, each
 * stopping the lower ones), which stay editable on the canvas.
 */
export function TierHelperDialog({
  open,
  onOpenChange,
  initialTiers,
  replacesRules,
  prizes,
  currency,
  onApply,
}: TierHelperDialogProps) {
  const t = useTranslations('dashboard.growth.builder.tiers');
  const tf = useTranslations('dashboard.growth.builder.fields');
  const locale = useLocale();
  const starter = () =>
    starterTiers({ bronze: t('defaults.bronze'), silver: t('defaults.silver'), gold: t('defaults.gold') });
  const [tiers, setTiers] = useState<readonly SpendTier[]>(() => initialTiers ?? starter());
  const [submitted, setSubmitted] = useState(false);
  const issues: readonly TierIssue[] = validateTiers(tiers);
  const visibleIssues = submitted ? issues : [];
  const issuesAt = (index: number) => visibleIssues.filter((issue) => issue.index === index);

  const update = (index: number, patch: Partial<SpendTier>) =>
    setTiers((current) =>
      current.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
    );

  const add = () =>
    setTiers((current) => {
      const last = current[current.length - 1];
      const nextMin = last ? (BigInt(last.minAmount || '0') * 2n).toString() : '50000';
      return [
        ...current,
        {
          key: freeKey(current),
          name: t('newTier', { number: current.length + 1 }),
          minAmount: nextMin,
          voucherValue: null,
          giftId: null,
          drawEntries: null,
          validDays: 30,
        },
      ];
    });

  const apply = () => {
    setSubmitted(true);
    if (issues.length > 0) return;
    onApply(tiers);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {replacesRules ? (
          <p className="rounded-lg bg-warning/15 p-3 text-sm">{t('replaces')}</p>
        ) : null}
        {visibleIssues.some((issue) => issue.index === null) ? (
          <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
            <CircleAlert aria-hidden="true" className="size-4" />
            {t('issues.too_few', { max: MAX_TIERS })}
          </p>
        ) : null}
        <ol className="space-y-3">
          {tiers.map((tier, index) => {
            const rowIssues = issuesAt(index);
            const prefix = `tier-${index}`;
            return (
              <li key={index} className="rounded-xl border p-3" aria-label={t('tierLabel', { number: index + 1 })}>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={`${prefix}-name`}>{t('name')}</Label>
                    <Input id={`${prefix}-name`} value={tier.name} onChange={(event) => update(index, { name: event.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${prefix}-min`}>{t('minAmount')}</Label>
                    <MoneyInput
                      id={`${prefix}-min`}
                      value={tier.minAmount === '' ? null : tier.minAmount}
                      onValueChange={(minor) => update(index, { minAmount: minor ?? '' })}
                      currency={currency}
                      locale={locale}
                      padOnBlur={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${prefix}-value`} hint={t('optional')}>{t('voucherValue')}</Label>
                    <MoneyInput
                      id={`${prefix}-value`}
                      value={tier.voucherValue}
                      onValueChange={(minor) => update(index, { voucherValue: minor })}
                      currency={currency}
                      locale={locale}
                      padOnBlur={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${prefix}-entries`} hint={t('optional')}>{t('drawEntries')}</Label>
                    <NumberInput
                      id={`${prefix}-entries`}
                      value={tier.drawEntries}
                      onValueChange={(value) => update(index, { drawEntries: value })}
                      min={1}
                      max={1000}
                      precision={0}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor={`${prefix}-gift`} hint={t('optional')}>{t('gift')}</Label>
                    <Combobox
                      id={`${prefix}-gift`}
                      clearable
                      options={prizes.map((prize) => ({ value: prize.id, label: prize.label, description: prize.hint }))}
                      value={tier.giftId}
                      onValueChange={(giftId) => update(index, { giftId })}
                      labels={{
                        placeholder: t('noGift'),
                        searchPlaceholder: tf('search'),
                        empty: tf('empty.prizes'),
                        clear: tf('clear'),
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${prefix}-days`}>{t('validDays')}</Label>
                    <NumberInput
                      id={`${prefix}-days`}
                      value={tier.validDays}
                      onValueChange={(value) => update(index, { validDays: value ?? 30 })}
                      min={1}
                      max={3650}
                      precision={0}
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      leadingIcon={<Trash />}
                      disabled={tiers.length <= 2}
                      onClick={() => setTiers((current) => current.filter((_, i) => i !== index))}
                    >
                      {t('remove')}
                    </Button>
                  </div>
                </div>
                {rowIssues.length > 0 ? (
                  <ul className="mt-2 space-y-1" role="alert">
                    {rowIssues.map((issue) => (
                      <li key={issue.code} className="flex items-center gap-1.5 text-xs text-destructive">
                        <CircleAlert aria-hidden="true" className="size-3.5" />
                        {t(`issues.${issue.code}`, { max: MAX_TIERS })}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
        <Button variant="outline" leadingIcon={<Plus />} disabled={tiers.length >= MAX_TIERS} onClick={add}>
          {t('add')}
        </Button>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button onClick={apply}>{t('apply')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
