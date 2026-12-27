'use client';

import { CATALOG_LIMITS, OPTION_NAME_MAX_LENGTH } from '@pravah/catalog';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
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
import { Input } from '@pravah/ui-web/components/input';
import { Section } from '@pravah/ui-web/components/section';
import { Switch } from '@pravah/ui-web/components/switch';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { Plus, Settings2, Trash2, Wand2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useErrorText } from '../../shared/use-error-text';
import {
  blankVariantRow,
  type OptionAxisRow,
  type ProductFormValues,
  type VariantRow,
} from '../form-model';
import {
  combinationCount,
  syncVariantRows,
  usableAxes,
  variantLabel,
  withSingleDefault,
  type RowBuilders,
} from '../variant-grid';
import { PriceHints, PriceInputs, TierEditor } from './pricing-fields';

const builders: RowBuilders<VariantRow> = {
  // a moved row keeps its id, SKU and prices; its name is derived again from the new options
  reuse: (row, options) => ({ ...row, options, name: '' }),
  create: (options, template) => blankVariantRow(options, template),
};

const SKU_PART = /[^A-Z0-9]+/g;

/** "TEE" + ["M", "Navy blue"] → "TEE-M-NAVYBLUE": a starting point merchants can edit. */
export function suggestSku(base: string, values: readonly string[]): string {
  return [base, ...values]
    .map((part) => part.toUpperCase().replace(SKU_PART, ''))
    .filter((part) => part !== '')
    .join('-')
    .slice(0, CATALOG_LIMITS.maxSkuLength);
}

export interface VariantsSectionProps {
  readonly currency: string;
}

/**
 * Variants and prices. Without options the product has one variant priced here; with options the
 * axes (Size, Colour, ...) generate the variant grid, each row with its own SKU, barcode and prices.
 */
export function VariantsSection({ currency }: VariantsSectionProps) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  const { control, getValues, setValue } = useFormContext<ProductFormValues>();
  const variants = useFieldArray({ control, name: 'variants', keyName: 'key' });
  const hasVariants = useWatch({ control, name: 'hasVariants' });
  const [confirmSingle, setConfirmSingle] = useState(false);

  const turnOn = () => {
    const axes = getValues('optionAxes');
    const nextAxes = axes.length > 0 ? axes : [{ name: '', values: [] }];
    setValue('optionAxes', nextAxes, { shouldDirty: true });
    setValue('hasVariants', true, { shouldDirty: true });
    if (usableAxes(nextAxes).length > 0) {
      variants.replace(syncVariantRows([], nextAxes, getValues('variants'), builders));
    }
  };

  const turnOff = () => {
    const rows = getValues('variants');
    const keep = rows.find((row) => row.isDefault) ?? rows[0] ?? blankVariantRow();
    variants.replace([{ ...keep, options: {}, name: '', isDefault: true }]);
    setValue('hasVariants', false, { shouldDirty: true });
    setConfirmSingle(false);
  };

  return (
    <Section variant="card" title={t('title')} description={t('description')}>
      <Switch
        checked={hasVariants}
        onCheckedChange={(checked) => {
          if (checked) turnOn();
          else if (getValues('variants').length > 1) setConfirmSingle(true);
          else turnOff();
        }}
        label={t('hasVariants')}
        description={t('hasVariantsHint')}
      />
      {hasVariants ? (
        <>
          <OptionAxesEditor
            onAxesChange={(previous, next) => {
              if (usableAxes(next).length === 0) return;
              variants.replace(syncVariantRows(previous, next, getValues('variants'), builders));
            }}
          />
          <VariantGrid currency={currency} fields={variants.fields} />
        </>
      ) : (
        <SingleVariant currency={currency} />
      )}
      <ConfirmDialog
        open={confirmSingle}
        onOpenChange={setConfirmSingle}
        title={t('removeOptionsTitle')}
        description={t('removeOptionsDescription')}
        confirmLabel={t('removeOptionsConfirm')}
        destructive
        onConfirm={turnOff}
      />
    </Section>
  );
}

function OptionAxesEditor({
  onAxesChange,
}: {
  readonly onAxesChange: (previous: OptionAxisRow[], next: OptionAxisRow[]) => void;
}) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  const errorText = useErrorText();
  const { control, getValues, setValue } = useFormContext<ProductFormValues>();
  const axes = useWatch({ control, name: 'optionAxes' });
  const count = combinationCount(axes);

  const change = (next: OptionAxisRow[]) => {
    const previous = getValues('optionAxes');
    setValue('optionAxes', next, { shouldDirty: true, shouldValidate: false });
    onAxesChange(previous, next);
  };

  return (
    <div className="flex flex-col gap-4">
      {axes.map((axis, index) => (
        <div
          key={index}
          className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-start"
        >
          <FormField
            control={control}
            name={`optionAxes.${index}.name`}
            render={({ field }) => (
              <FormItem className="gap-1">
                <FormLabel>{t('axisName')}</FormLabel>
                <FormControl>
                  <Input
                    ref={field.ref}
                    name={field.name}
                    value={axis.name}
                    maxLength={OPTION_NAME_MAX_LENGTH}
                    placeholder={t('axisNamePlaceholder')}
                    onBlur={field.onBlur}
                    onChange={(event) =>
                      change(axes.map((a, i) => (i === index ? { ...a, name: event.target.value } : a)))
                    }
                  />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name={`optionAxes.${index}.values`}
            render={({ fieldState }) => (
              <FormItem className="gap-1">
                <FormLabel>{t('axisValues')}</FormLabel>
                <FormControl>
                  <TagInput
                    value={axis.values}
                    onChange={(values) =>
                      change(axes.map((a, i) => (i === index ? { ...a, values } : a)))
                    }
                    max={CATALOG_LIMITS.maxOptionValues}
                    invalid={fieldState.invalid}
                    validate={(value, existing) =>
                      existing.some((v) => v.toLowerCase() === value.trim().toLowerCase())
                        ? t('valueExists')
                        : null
                    }
                    labels={{
                      placeholder: t('axisValuesPlaceholder'),
                      remove: (value) => t('removeValue', { value }),
                      limitReached: (max) => t('valuesLimit', { max }),
                    }}
                  />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <IconButton
            type="button"
            variant="ghost"
            label={t('removeAxis', { name: axis.name || t('axisNumber', { number: index + 1 }) })}
            className="sm:mt-6"
            onClick={() => change(axes.filter((_, i) => i !== index))}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leadingIcon={<Plus />}
          disabled={axes.length >= CATALOG_LIMITS.maxOptionAxes}
          onClick={() => change([...axes, { name: '', values: [] }])}
        >
          {t('addAxis')}
        </Button>
        <span
          className={`text-sm ${count > CATALOG_LIMITS.maxVariants ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
          aria-live="polite"
        >
          {count > CATALOG_LIMITS.maxVariants
            ? t('tooMany', { count, max: CATALOG_LIMITS.maxVariants })
            : t('combinations', { count })}
        </span>
      </div>
    </div>
  );
}

interface GridProps {
  readonly currency: string;
  readonly fields: readonly { readonly key: string }[];
}

/** One row per combination: default, SKU, barcode and prices, with more in a details dialog. */
function VariantGrid({ currency, fields }: GridProps) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  const errorText = useErrorText();
  const { control, getValues, setValue } = useFormContext<ProductFormValues>();
  const rows = useWatch({ control, name: 'variants' });
  const axes = usableAxes(useWatch({ control, name: 'optionAxes' }));
  const name = useWatch({ control, name: 'name' });
  const [detailsFor, setDetailsFor] = useState<number | null>(null);

  if (fields.length === 0 || axes.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('gridEmpty')}</p>;
  }

  const setDefault = (index: number) => {
    setValue(
      'variants',
      withSingleDefault(getValues('variants').map((row, i) => ({ ...row, isDefault: i === index }))),
      { shouldDirty: true },
    );
  };

  const copyPrices = () => {
    const current = getValues('variants');
    const source = current.find((row) => row.isDefault) ?? current[0];
    if (!source) return;
    setValue(
      'variants',
      current.map((row) => ({ ...row, mrp: source.mrp, selling: source.selling, cost: source.cost })),
      { shouldDirty: true },
    );
  };

  const fillSkus = () => {
    const base = name.trim().split(/\s+/).slice(0, 2).join(' ');
    setValue(
      'variants',
      getValues('variants').map((row) =>
        row.sku.trim() !== ''
          ? row
          : { ...row, sku: suggestSku(base, axes.map((axis) => row.options[axis.name] ?? '')) },
      ),
      { shouldDirty: true },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copyPrices}>
          {t('copyPrices')}
        </Button>
        <Button type="button" variant="outline" size="sm" leadingIcon={<Wand2 />} onClick={fillSkus}>
          {t('fillSkus')}
        </Button>
      </div>
      <div role="table" aria-label={t('gridLabel')} className="flex flex-col gap-3 md:gap-0">
        <div
          role="row"
          className="hidden gap-2 border-b border-border px-2 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase md:grid md:grid-cols-[3rem_minmax(7rem,1.2fr)_repeat(5,minmax(6.5rem,1fr))_2.5rem]"
        >
          <span role="columnheader">{t('columns.default')}</span>
          <span role="columnheader">{t('columns.variant')}</span>
          <span role="columnheader">{t('columns.sku')}</span>
          <span role="columnheader">{t('columns.barcode')}</span>
          <span role="columnheader">{t('columns.mrp')}</span>
          <span role="columnheader">{t('columns.selling')}</span>
          <span role="columnheader">{t('columns.cost')}</span>
          <span role="columnheader" className="sr-only">
            {t('columns.more')}
          </span>
        </div>
        {fields.map((field, index) => {
          const row = rows[index];
          if (!row) return null;
          const label = variantLabel(row.options, axes);
          return (
            <div
              role="row"
              key={field.key}
              className="grid grid-cols-2 items-start gap-2 rounded-lg border border-border p-3 md:grid-cols-[3rem_minmax(7rem,1.2fr)_repeat(5,minmax(6.5rem,1fr))_2.5rem] md:rounded-none md:border-0 md:border-b md:px-2 md:py-2"
            >
              <div role="cell" className="order-first flex items-center gap-2 md:order-none md:h-8">
                <input
                  type="radio"
                  name="default-variant"
                  checked={row.isDefault}
                  onChange={() => setDefault(index)}
                  aria-label={t('makeDefault', { name: label })}
                  className="size-4 accent-primary"
                />
                <span className="text-xs text-muted-foreground md:sr-only">{t('columns.default')}</span>
              </div>
              <div role="cell" className="order-first col-span-2 flex min-h-8 flex-wrap items-center gap-2 md:order-none md:col-span-1">
                <span className="font-medium">{label}</span>
                {row.id === null ? (
                  <Badge variant="info" size="sm">
                    {t('new')}
                  </Badge>
                ) : null}
              </div>
              {(['sku', 'barcode'] as const).map((key) => (
                <div role="cell" key={key}>
                  <FormField
                    control={control}
                    name={`variants.${index}.${key}`}
                    render={({ field: input }) => (
                      <FormItem className="gap-1">
                        <FormLabel className="md:sr-only">{t(`columns.${key}`)}</FormLabel>
                        <FormControl>
                          <Input
                            {...input}
                            size="sm"
                            autoComplete="off"
                            maxLength={key === 'sku' ? CATALOG_LIMITS.maxSkuLength : CATALOG_LIMITS.maxBarcodeLength}
                            aria-label={`${t(`columns.${key}`)} · ${label}`}
                          />
                        </FormControl>
                        <FormMessage t={errorText} />
                      </FormItem>
                    )}
                  />
                </div>
              ))}
              <PriceInputs index={index} currency={currency} compact cells />
              <div role="cell" className="flex items-start justify-end md:h-8 md:items-center">
                <IconButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  label={t('details', { name: label })}
                  onClick={() => setDetailsFor(index)}
                >
                  <Settings2 />
                </IconButton>
              </div>
            </div>
          );
        })}
      </div>
      <VariantDetailsDialog
        index={detailsFor}
        currency={currency}
        label={detailsFor === null ? '' : variantLabel(rows[detailsFor]?.options ?? {}, axes)}
        onClose={() => setDetailsFor(null)}
      />
    </div>
  );
}

/** Wholesale tiers and stock settings of one variant. */
function VariantDetailsDialog({
  index,
  currency,
  label,
  onClose,
}: {
  readonly index: number | null;
  readonly currency: string;
  readonly label: string;
  readonly onClose: () => void;
}) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  return (
    <Dialog open={index !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t('detailsTitle', { name: label })}</DialogTitle>
          <DialogDescription>{t('detailsDescription')}</DialogDescription>
        </DialogHeader>
        {index === null ? null : (
          <div className="flex flex-col gap-6">
            <PriceHints index={index} />
            <TierEditor index={index} currency={currency} />
            <StockFields index={index} />
          </div>
        )}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t('done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Whether stock is counted for the variant and when it counts as low. */
function StockFields({ index }: { readonly index: number }) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  const tracked = useWatch({ control, name: `variants.${index}.trackInventory` });
  return (
    <div className="flex flex-col gap-3">
      <FormField
        control={control}
        name={`variants.${index}.trackInventory`}
        render={({ field }) => (
          <Switch
            checked={field.value}
            onCheckedChange={field.onChange}
            label={t('trackInventory')}
            description={t('trackInventoryHint')}
          />
        )}
      />
      {tracked ? (
        <FormField
          control={control}
          name={`variants.${index}.reorderLevel`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('reorderLevel')}</FormLabel>
              <FormControl>
                <Input {...field} inputMode="decimal" autoComplete="off" placeholder="0" className="max-w-40" />
              </FormControl>
              <FormMessage t={errorText} />
            </FormItem>
          )}
        />
      ) : null}
    </div>
  );
}

/** A product without options: one variant's SKU, barcode, prices, tiers and stock settings. */
function SingleVariant({ currency }: { readonly currency: string }) {
  const t = useTranslations('dashboard.catalog.editor.variants');
  const errorText = useErrorText();
  const { control } = useFormContext<ProductFormValues>();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {(['sku', 'barcode'] as const).map((key) => (
          <FormField
            key={key}
            control={control}
            name={`variants.0.${key}`}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t(`columns.${key}`)}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    autoComplete="off"
                    maxLength={key === 'sku' ? CATALOG_LIMITS.maxSkuLength : CATALOG_LIMITS.maxBarcodeLength}
                  />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <PriceInputs index={0} currency={currency} />
      </div>
      <PriceHints index={0} />
      <TierEditor index={0} currency={currency} />
      <StockFields index={0} />
    </div>
  );
}
