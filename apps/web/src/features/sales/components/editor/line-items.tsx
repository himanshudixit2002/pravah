'use client';

import { type MoneyJson } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import { FormControl, FormField, FormItem, FormMessage } from '@pravah/ui-web/components/form';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { MoneyText } from '@/components/money-text';
import { useFormErrorTranslator } from '../../common/form-errors';
import {
  basisPointsToPercent,
  blankLine,
  DISCOUNT_KINDS,
  lineFromProduct,
  LINE_UNITS,
  type DocumentFormValues,
} from '../../model/document-form';
import { type PricingIssue } from '../../model/pricing';
import { ProductTypeahead, type ProductSearcher } from '../product-typeahead';

export interface LineItemsProps {
  readonly currency: string;
  readonly gstRates: readonly number[];
  readonly search: ProductSearcher;
  /** Line totals by key from the live totals (taxable before tax arrives, total after). */
  readonly lineAmounts: ReadonlyMap<string, MoneyJson>;
  readonly issues: readonly PricingIssue[];
  readonly nextKey: () => string;
  readonly disabled?: boolean | undefined;
}

/**
 * The document's lines: item (catalog search or free text), HSN/SAC, quantity and unit, price
 * (with or without GST), discount, GST rate and the line amount. Rows stack as cards on phones.
 */
export function LineItems({
  currency,
  gstRates,
  search,
  lineAmounts,
  issues,
  nextKey,
  disabled = false,
}: LineItemsProps) {
  const t = useTranslations('dashboard.sales.editor.lines');
  const tError = useFormErrorTranslator();
  const locale = useLocale();
  const form = useFormContext<DocumentFormValues>();
  const { fields, append, remove, update } = useFieldArray({ control: form.control, name: 'lines' });
  const lines = useWatch({ control: form.control, name: 'lines' });
  const rateOptions = gstRates.map((rate) => ({
    value: String(rate),
    label: `${basisPointsToPercent(rate)}%`,
  }));

  return (
    <section aria-labelledby="lines-heading" className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="lines-heading" className="text-base font-semibold">
          {t('title')}
        </h2>
        <span className="text-sm text-muted-foreground">{t('count', { count: fields.length })}</span>
      </div>
      <ol className="grid gap-3">
        {fields.map((field, index) => {
          const line = lines[index];
          const key = line?.key ?? field.id;
          const issue = issues.find((candidate) => candidate.key === key);
          const amount = lineAmounts.get(key);
          return (
            <li
              key={field.id}
              className="grid gap-3 rounded-xl border border-border p-3 lg:grid-cols-12 lg:items-start"
              aria-label={t('lineLabel', { number: index + 1 })}
            >
              <div className="lg:col-span-4">
                <FormField
                  control={form.control}
                  name={`lines.${index}.description`}
                  render={({ field: description, fieldState }) => (
                    <FormItem>
                      <Label htmlFor={`line-${field.id}-item`} className="lg:sr-only">
                        {t('item')}
                      </Label>
                      <FormControl>
                        <ProductTypeahead
                          id={`line-${field.id}-item`}
                          aria-label={t('itemNumber', { number: index + 1 })}
                          value={description.value}
                          invalid={fieldState.invalid}
                          disabled={disabled}
                          search={search}
                          onTextChange={(text) => {
                            description.onChange(text);
                            // Typing over a picked product turns the line into free text.
                            if (line?.variantId) {
                              form.setValue(`lines.${index}.variantId`, null);
                              form.setValue(`lines.${index}.productId`, null);
                            }
                          }}
                          onPick={(product) => update(index, lineFromProduct(key, product, line?.quantity ?? '1'))}
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-7 lg:grid-cols-7">
                <FormField
                  control={form.control}
                  name={`lines.${index}.hsnSac`}
                  render={({ field: hsn }) => (
                    <FormItem className="lg:col-span-1">
                      <Label className="text-xs text-muted-foreground lg:sr-only">{t('hsnSac')}</Label>
                      <FormControl>
                        <Input
                          {...hsn}
                          aria-label={t('hsnSac')}
                          inputMode="numeric"
                          maxLength={8}
                          placeholder={t('hsnPlaceholder')}
                          disabled={disabled}
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`lines.${index}.quantity`}
                  render={({ field: quantity }) => (
                    <FormItem className="lg:col-span-1">
                      <Label className="text-xs text-muted-foreground lg:sr-only">{t('quantity')}</Label>
                      <FormControl>
                        <Input
                          {...quantity}
                          aria-label={t('quantity')}
                          inputMode="decimal"
                          disabled={disabled}
                          className="tabular-nums"
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`lines.${index}.unit`}
                  render={({ field: unit }) => (
                    <FormItem className="lg:col-span-1">
                      <Label className="text-xs text-muted-foreground lg:sr-only">{t('unit')}</Label>
                      <SimpleSelect
                        aria-label={t('unit')}
                        value={unit.value}
                        onValueChange={unit.onChange}
                        disabled={disabled}
                        options={LINE_UNITS.map((code) => ({ value: code, label: code }))}
                      />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`lines.${index}.unitPrice`}
                  render={({ field: price }) => (
                    <FormItem className="lg:col-span-2">
                      <Label className="text-xs text-muted-foreground lg:sr-only">{t('price')}</Label>
                      <FormControl>
                        <MoneyInput
                          aria-label={t('price')}
                          value={price.value}
                          onValueChange={price.onChange}
                          onBlur={price.onBlur}
                          currency={currency}
                          locale={locale}
                          disabled={disabled}
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`lines.${index}.taxRateBasisPoints`}
                  render={({ field: rate }) => (
                    <FormItem className="lg:col-span-2">
                      <Label className="text-xs text-muted-foreground lg:sr-only">{t('gstRate')}</Label>
                      <SimpleSelect
                        aria-label={t('gstRate')}
                        value={String(rate.value)}
                        disabled={disabled}
                        onValueChange={(value) => {
                          const basisPoints = Number(value);
                          rate.onChange(basisPoints);
                          form.setValue(`lines.${index}.supplyType`, basisPoints === 0 ? 'nil_rated' : 'taxable');
                        }}
                        options={
                          rateOptions.some((option) => option.value === String(rate.value))
                            ? rateOptions
                            : [...rateOptions, { value: String(rate.value), label: `${basisPointsToPercent(rate.value)}%` }]
                        }
                      />
                    </FormItem>
                  )}
                />
                <div className="col-span-2 flex flex-wrap items-center gap-3 sm:col-span-4 lg:col-span-7">
                  <FormField
                    control={form.control}
                    name={`lines.${index}.priceIncludesTax`}
                    render={({ field: inclusive }) => (
                      <FormItem className="flex flex-row items-center gap-2">
                        <FormControl>
                          <Switch
                            checked={inclusive.value}
                            onCheckedChange={inclusive.onChange}
                            disabled={disabled}
                            aria-label={t('inclusive')}
                          />
                        </FormControl>
                        <span className="text-sm text-muted-foreground">{t('inclusive')}</span>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`lines.${index}.discountKind`}
                    render={({ field: kind }) => (
                      <FormItem className="flex flex-row items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t('discount')}</span>
                        <SimpleSelect
                          aria-label={t('discountKind')}
                          value={kind.value}
                          disabled={disabled}
                          size="sm"
                          className="w-28"
                          onValueChange={(value) => {
                            kind.onChange(value);
                            form.setValue(`lines.${index}.discountValue`, '');
                          }}
                          options={DISCOUNT_KINDS.map((option) => ({
                            value: option,
                            label: t(`discountKinds.${option}`),
                          }))}
                        />
                      </FormItem>
                    )}
                  />
                  {line?.discountKind === 'percent' ? (
                    <FormField
                      control={form.control}
                      name={`lines.${index}.discountValue`}
                      render={({ field: value }) => (
                        <FormItem>
                          <FormControl>
                            <Input
                              {...value}
                              aria-label={t('discountPercent')}
                              inputMode="decimal"
                              className="h-8 w-24 tabular-nums"
                              placeholder="%"
                              disabled={disabled}
                            />
                          </FormControl>
                          <FormMessage t={tError} />
                        </FormItem>
                      )}
                    />
                  ) : null}
                  {line?.discountKind === 'flat' ? (
                    <FormField
                      control={form.control}
                      name={`lines.${index}.discountValue`}
                      render={({ field: value }) => (
                        <FormItem>
                          <FormControl>
                            <MoneyInput
                              aria-label={t('discountAmount')}
                              value={value.value === '' ? null : value.value}
                              onValueChange={(minor) => value.onChange(minor ?? '')}
                              currency={currency}
                              locale={locale}
                              className="h-8 w-32"
                              disabled={disabled}
                            />
                          </FormControl>
                          <FormMessage t={tError} />
                        </FormItem>
                      )}
                    />
                  ) : null}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 lg:col-span-1 lg:flex-col lg:items-end">
                <span className="text-sm font-medium tabular-nums" aria-label={t('amount')}>
                  {amount ? <MoneyText value={amount} /> : '—'}
                </span>
                <IconButton
                  label={t('remove', { number: index + 1 })}
                  size="sm"
                  disabled={disabled || fields.length === 1}
                  onClick={() => remove(index)}
                >
                  <Trash2 />
                </IconButton>
              </div>
              {issue ? (
                <p role="alert" className="text-sm text-destructive lg:col-span-12">
                  {t(`issues.${issue.code}`)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      <div>
        <Button
          type="button"
          variant="outline"
          leadingIcon={<Plus />}
          disabled={disabled}
          onClick={() => append(blankLine(nextKey()))}
        >
          {t('add')}
        </Button>
      </div>
    </section>
  );
}
