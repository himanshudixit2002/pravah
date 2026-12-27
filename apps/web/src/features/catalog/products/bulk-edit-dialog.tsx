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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { toast } from '@pravah/ui-web/components/toaster';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { CategoryOption } from '../categories/category-tree';
import { bulkEditProductsAction, type BulkResult } from '../server/bulk-actions';
import { RootError } from '../shared/root-error';
import { useErrorText } from '../shared/use-error-text';
import {
  BulkEditFormSchema,
  EMPTY_BULK_FORM,
  KEEP,
  NO_CATEGORY,
  toBulkRequest,
  type BulkEditFormValues,
} from './bulk-edit-model';

export interface BulkEditDialogProps {
  readonly orgSlug: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly productIds: readonly string[];
  readonly categories: readonly CategoryOption[];
  readonly taxSlabs: readonly number[];
  readonly canPublish: boolean;
  readonly onDone: () => void;
}

/** Price by a percentage, tax rate, category, tags, status and the marketplace, for a selection. */
export function BulkEditDialog({
  orgSlug,
  open,
  onOpenChange,
  productIds,
  categories,
  taxSlabs,
  canPublish,
  onDone,
}: BulkEditDialogProps) {
  const t = useTranslations('dashboard.catalog.bulk');
  const format = useFormatter();
  const errorText = useErrorText();
  const form = useZodForm({ schema: BulkEditFormSchema, defaultValues: EMPTY_BULK_FORM });
  const [result, setResult] = useState<BulkResult | null>(null);

  const close = (next: boolean) => {
    if (!next) {
      form.reset(EMPTY_BULK_FORM);
      setResult(null);
    }
    onOpenChange(next);
  };

  const submit = async (values: BulkEditFormValues) => {
    const request = toBulkRequest(values);
    if (request === null) return;
    const outcome = await bulkEditProductsAction({ orgSlug, productIds: [...productIds], ...request });
    if (!outcome.ok) {
      form.setError('root', { type: outcome.error.code, message: outcome.error.message });
      return;
    }
    toast.success(t('done', { updated: outcome.data.updated, skipped: outcome.data.skipped }));
    onDone();
    if (outcome.data.skipped === 0) close(false);
    else setResult(outcome.data);
  };

  const keep = { value: KEEP, label: t('keep') };
  const slabOptions = [keep, ...taxSlabs.map((bp) => ({ value: String(bp), label: format.number(bp / 10_000, 'percent') }))];
  const categoryOptions = [
    { value: KEEP, label: t('keep') },
    { value: NO_CATEGORY, label: t('noCategory') },
    ...categories.map((category) => ({ value: category.id, label: category.trail })),
  ];
  const skipped = result?.outcomes.filter((outcome) => outcome.status === 'skipped') ?? [];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t('title', { count: productIds.length })}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t('done', { updated: result.updated, skipped: result.skipped })}</p>
            <ul className="max-h-60 overflow-y-auto rounded-md border border-border text-sm">
              {skipped.map((outcome) => (
                <li key={outcome.productId} className="border-b border-border px-3 py-2 last:border-b-0">
                  {errorText(outcome.reason ?? 'UNEXPECTED') ?? t('skippedUnknown')}
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button type="button" onClick={() => close(false)}>
                {t('close')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <Form form={form} onSubmit={submit} className="gap-4">
            <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
              <legend className="px-1 text-sm font-medium">{t('price')}</legend>
              <FormField
                control={form.control}
                name="priceField"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('priceField')}</FormLabel>
                    <FormControl>
                      <SimpleSelect
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'selling', label: t('fields.selling') },
                          { value: 'mrp', label: t('fields.mrp') },
                          { value: 'cost', label: t('fields.cost') },
                        ]}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="percent"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{t('percent')}</FormLabel>
                    <FormControl>
                      <NumberInput
                        ref={field.ref}
                        value={field.value}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        precision={2}
                        min={-99.99}
                        max={1000}
                        unit="%"
                        placeholder="10"
                        invalid={fieldState.invalid}
                      />
                    </FormControl>
                    <FormMessage t={errorText} />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="rounding"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('rounding')}</FormLabel>
                    <FormControl>
                      <SimpleSelect
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'none', label: t('roundingNone') },
                          { value: 'rupee', label: t('roundingRupee') },
                        ]}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="taxRate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('taxRate')}</FormLabel>
                    <FormControl>
                      <SimpleSelect value={field.value} onValueChange={field.onChange} options={slabOptions} />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('category')}</FormLabel>
                    <FormControl>
                      <Combobox
                        options={categoryOptions}
                        value={field.value}
                        onValueChange={(value) => field.onChange(value ?? KEEP)}
                        labels={{ searchPlaceholder: t('categorySearch'), empty: t('categoryEmpty') }}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              {(['addTags', 'removeTags'] as const).map((name) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(name)}</FormLabel>
                      <FormControl>
                        <TagInput
                          value={field.value}
                          onChange={field.onChange}
                          max={30}
                          labels={{
                            placeholder: t('tagsPlaceholder'),
                            remove: (tag) => t('removeTag', { tag }),
                            limitReached: (max) => t('tagsLimit', { max }),
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              ))}
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('status')}</FormLabel>
                    <FormControl>
                      <SimpleSelect
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[keep, { value: 'active', label: t('active') }, { value: 'draft', label: t('draft') }]}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              {canPublish ? (
                <FormField
                  control={form.control}
                  name="marketplace"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('marketplace')}</FormLabel>
                      <FormControl>
                        <SimpleSelect
                          value={field.value}
                          onValueChange={field.onChange}
                          options={[
                            keep,
                            { value: 'publish', label: t('publish') },
                            { value: 'unpublish', label: t('unpublish') },
                          ]}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              ) : null}
            </div>
            <RootError errorText={errorText} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => close(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                {t('apply', { count: productIds.length })}
              </Button>
            </DialogFooter>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
