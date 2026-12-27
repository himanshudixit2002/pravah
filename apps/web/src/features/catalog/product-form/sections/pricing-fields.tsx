'use client';

import { CATALOG_LIMITS } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFieldArray,
  useFormContext,
  useWatch,
} from '@pravah/ui-web/components/form';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { Plus, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { compareMinorUnits, isMinorUnits } from '../../shared/minor-units';
import { useErrorText } from '../../shared/use-error-text';
import type { ProductFormValues } from '../form-model';

const PRICE_FIELDS = ['mrp', 'selling', 'cost'] as const;
type PriceField = (typeof PRICE_FIELDS)[number];

export interface PriceInputsProps {
  readonly index: number;
  readonly currency: string;
  /** Hide the visible labels on wide screens (the variant grid labels its columns). */
  readonly compact?: boolean | undefined;
  /** Wrap each input in a `role="cell"` element (inside the variant grid's rows). */
  readonly cells?: boolean | undefined;
}

/** MRP, selling price and cost of one variant, in minor units through `MoneyInput`. */
export function PriceInputs({ index, currency, compact, cells }: PriceInputsProps) {
  const t = useTranslations('dashboard.catalog.editor.pricing');
  const locale = useLocale();
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  return (
    <>
      {PRICE_FIELDS.map((price: PriceField) => (
        <div key={price} role={cells ? 'cell' : undefined} className={cells ? undefined : 'contents'}>
        <FormField
          control={control}
          name={`variants.${index}.${price}`}
          render={({ field, fieldState }) => (
            <FormItem className={compact ? 'gap-1' : undefined}>
              <FormLabel className={compact ? 'md:sr-only' : undefined}>
                {t(price)}
                {price === 'selling' ? <span aria-hidden="true"> *</span> : null}
              </FormLabel>
              <FormControl>
                <MoneyInput
                  ref={field.ref}
                  name={field.name}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  currency={currency}
                  locale={locale}
                  invalid={fieldState.invalid}
                  size={compact ? 'sm' : 'md'}
                />
              </FormControl>
              <FormMessage t={errorText} />
            </FormItem>
          )}
        />
        </div>
      ))}
    </>
  );
}

/** `part / whole` as a fraction with four decimals (display only; money stays in minor units). */
function fractionOf(part: bigint, whole: bigint): number {
  return Number((part * 10_000n) / whole) / 10_000;
}

/** "20% off MRP · margin 35%": computed exactly from the minor units the merchant typed. */
export function PriceHints({ index }: { readonly index: number }) {
  const t = useTranslations('dashboard.catalog.editor.pricing');
  const format = useFormatter();
  const { control } = useFormContext<ProductFormValues>();
  const [mrp, selling, cost] = useWatch({
    control,
    name: [`variants.${index}.mrp`, `variants.${index}.selling`, `variants.${index}.cost`],
  });
  const hints: string[] = [];
  if (isMinorUnits(selling) && isMinorUnits(mrp) && BigInt(mrp) > 0n && compareMinorUnits(selling, mrp) < 0) {
    const off = fractionOf(BigInt(mrp) - BigInt(selling), BigInt(mrp));
    hints.push(t('discount', { percent: format.number(off, 'percent') }));
  }
  if (isMinorUnits(selling) && isMinorUnits(cost) && BigInt(selling) > 0n) {
    const margin = fractionOf(BigInt(selling) - BigInt(cost), BigInt(selling));
    hints.push(t('margin', { percent: format.number(margin, 'percent') }));
  }
  if (hints.length === 0) return null;
  return <p className="text-xs text-muted-foreground">{hints.join(' · ')}</p>;
}

/** Wholesale tiers of one variant: from N units, this price (each at most the MRP). */
export function TierEditor({ index, currency }: { readonly index: number; readonly currency: string }) {
  const t = useTranslations('dashboard.catalog.editor.pricing');
  const locale = useLocale();
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: `variants.${index}.tiers`,
    keyName: 'key',
  });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium">{t('tiers')}</legend>
      <p className="text-xs text-muted-foreground">{t('tiersHint')}</p>
      {fields.map((field, tierIndex) => (
        <div key={field.key} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
          <FormField
            control={control}
            name={`variants.${index}.tiers.${tierIndex}.minQuantity`}
            render={({ field: quantity, fieldState }) => (
              <FormItem className="gap-1">
                <FormLabel className={tierIndex > 0 ? 'sr-only' : undefined}>
                  {t('tierQuantity')}
                </FormLabel>
                <FormControl>
                  <NumberInput
                    ref={quantity.ref}
                    value={quantity.value}
                    onValueChange={quantity.onChange}
                    onBlur={quantity.onBlur}
                    min={1}
                    precision={0}
                    invalid={fieldState.invalid}
                  />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name={`variants.${index}.tiers.${tierIndex}.price`}
            render={({ field: price, fieldState }) => (
              <FormItem className="gap-1">
                <FormLabel className={tierIndex > 0 ? 'sr-only' : undefined}>
                  {t('tierPrice')}
                </FormLabel>
                <FormControl>
                  <MoneyInput
                    ref={price.ref}
                    value={price.value}
                    onValueChange={price.onChange}
                    onBlur={price.onBlur}
                    currency={currency}
                    locale={locale}
                    invalid={fieldState.invalid}
                  />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <IconButton
            type="button"
            variant="ghost"
            label={t('removeTier', { number: tierIndex + 1 })}
            onClick={() => remove(tierIndex)}
            className={tierIndex === 0 ? 'mt-7' : undefined}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leadingIcon={<Plus />}
          disabled={fields.length >= CATALOG_LIMITS.maxPriceTiers}
          onClick={() => append({ minQuantity: null, price: null })}
        >
          {t('addTier')}
        </Button>
      </div>
    </fieldset>
  );
}
