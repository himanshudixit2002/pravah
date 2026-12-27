'use client';

import type { HsnEntryDto } from '@pravah/tax';
import { Button } from '@pravah/ui-web/components/button';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFormContext,
  useWatch,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { Popover, PopoverContent, PopoverTrigger } from '@pravah/ui-web/components/popover';
import { Section } from '@pravah/ui-web/components/section';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useDebouncedValue } from '../../shared/use-debounced-value';
import { useErrorText } from '../../shared/use-error-text';
import { suggestHsnAction } from '../../server/lookup-actions';
import type { ProductFormValues } from '../form-model';

export interface TaxSectionProps {
  readonly orgSlug: string;
  /** Standard GST slabs in basis points (0, 500, 1200, 1800, 2800, ...). */
  readonly slabs: readonly number[];
}

/** Searches the HSN/SAC master as the merchant types (code or words such as "green tea"). */
function HsnFinder({ orgSlug, onPick }: { readonly orgSlug: string; readonly onPick: (entry: HsnEntryDto) => void }) {
  const t = useTranslations('dashboard.catalog.editor.tax');
  const format = useFormatter();
  const { control } = useFormContext<ProductFormValues>();
  const productName = useWatch({ control, name: 'name' });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 300);
  const suggestions = useQuery({
    queryKey: ['catalog', 'hsn', orgSlug, search],
    enabled: open && search.length >= 2,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const result = await suggestHsnAction({ orgSlug, query: search });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && query === '') setQuery(productName.trim().slice(0, 100));
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" leadingIcon={<Search />}>
          {t('find')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] p-3">
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('findPlaceholder')}
          aria-label={t('findPlaceholder')}
          maxLength={100}
          autoFocus
        />
        <div className="mt-2 max-h-72 overflow-y-auto" aria-live="polite">
          {suggestions.isFetching ? (
            <div className="flex justify-center p-4">
              <Spinner label={t('searching')} />
            </div>
          ) : suggestions.isError ? (
            <p className="p-3 text-sm text-destructive">{t('searchFailed')}</p>
          ) : (suggestions.data?.length ?? 0) === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">
              {search.length < 2 ? t('typeToSearch') : t('noMatches')}
            </p>
          ) : (
            <ul className="flex flex-col">
              {suggestions.data?.map((entry) => (
                <li key={entry.code}>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      onPick(entry);
                      setOpen(false);
                    }}
                  >
                    <span className="font-mono font-medium">{entry.code}</span>
                    <span className="line-clamp-2 text-muted-foreground">{entry.description}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('gstRate', { rate: format.number(entry.defaultRateBasisPoints / 10_000, 'percent') })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** HSN (goods) or SAC (services) code with suggestions, GST rate, cess and price inclusion. */
export function TaxSection({ orgSlug, slabs }: TaxSectionProps) {
  const t = useTranslations('dashboard.catalog.editor.tax');
  const format = useFormatter();
  const errorText = useErrorText();
  const { control, setValue } = useFormContext<ProductFormValues>();
  const type = useWatch({ control, name: 'type' });
  const rate = useWatch({ control, name: 'taxRateBasisPoints' });
  const rateOptions = [...new Set([...slabs, rate])]
    .sort((a, b) => a - b)
    .map((bp) => ({ value: String(bp), label: format.number(bp / 10_000, 'percent') }));

  const pick = (entry: HsnEntryDto) => {
    setValue('hsnSac', entry.code, { shouldDirty: true, shouldValidate: true });
    setValue('taxRateBasisPoints', entry.defaultRateBasisPoints, { shouldDirty: true });
    setValue('cessBasisPoints', entry.defaultCessBasisPoints, { shouldDirty: true });
    toast.success(
      t('picked', {
        code: entry.code,
        rate: format.number(entry.defaultRateBasisPoints / 10_000, 'percent'),
      }),
    );
  };

  return (
    <Section variant="card" title={t('title')} description={t('description')}>
      <FormField
        control={control}
        name="hsnSac"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{type === 'service' ? t('sac') : t('hsn')}</FormLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <FormControl>
                <Input
                  {...field}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  className="font-mono sm:max-w-48"
                  onChange={(event) => field.onChange(event.target.value.replace(/\D/g, ''))}
                />
              </FormControl>
              <HsnFinder orgSlug={orgSlug} onPick={pick} />
            </div>
            <FormDescription>{type === 'service' ? t('sacHint') : t('hsnHint')}</FormDescription>
            <FormMessage t={errorText} />
          </FormItem>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name="taxRateBasisPoints"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('rate')}</FormLabel>
              <FormControl>
                <SimpleSelect
                  options={rateOptions}
                  value={String(field.value)}
                  onValueChange={(value) => field.onChange(Number(value))}
                />
              </FormControl>
              <FormMessage t={errorText} />
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name="cessBasisPoints"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('cess')}</FormLabel>
              <FormControl>
                <NumberInput
                  ref={field.ref}
                  value={field.value / 100}
                  onValueChange={(value) => field.onChange(Math.round((value ?? 0) * 100))}
                  onBlur={field.onBlur}
                  min={0}
                  max={100}
                  precision={2}
                  unit="%"
                  invalid={fieldState.invalid}
                />
              </FormControl>
              <FormMessage t={errorText} />
            </FormItem>
          )}
        />
      </div>
      <FormField
        control={control}
        name="isTaxInclusive"
        render={({ field }) => (
          <Switch
            checked={field.value}
            onCheckedChange={field.onChange}
            label={t('inclusive')}
            description={t('inclusiveHint')}
          />
        )}
      />
    </Section>
  );
}
