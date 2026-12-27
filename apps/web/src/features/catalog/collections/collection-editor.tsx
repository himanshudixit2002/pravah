'use client';

import { COLLECTION_DESCRIPTION_MAX_LENGTH, COLLECTION_NAME_MAX_LENGTH } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import { DatePicker } from '@pravah/ui-web/components/date-picker';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@pravah/ui-web/components/sheet';
import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { applyActionError } from '@/lib/actions/apply-action-error';
import {
  createCollectionAction,
  deleteCollectionAction,
  saveCollectionAction,
} from '../server/collection-actions';
import { collectionProductsAction, type PickedProduct } from '../server/lookup-actions';
import { RootError } from '../shared/root-error';
import { useErrorText } from '../shared/use-error-text';
import {
  CollectionFormSchema,
  collectionToForm,
  emptyCollectionForm,
  windowOf,
  type CollectionFormValues,
} from './collection-form';
import type { CollectionOption } from './collection-window';
import { ProductPicker } from './product-picker';

export interface CollectionEditorProps {
  readonly orgSlug: string;
  /** The collection being edited, `null` for a new one; the sheet is open when `open` is true. */
  readonly collection: CollectionOption | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly timeZone: string;
}

const FIELDS = ['name', 'description', 'isFeatured', 'from', 'until', 'productIds'] as const;

/**
 * Name, description, featured flag, visibility window and the ordered products of a collection.
 * Mount it with a `key` per opening so every opening starts from the stored collection.
 */
export function CollectionEditor({ orgSlug, collection, open, onOpenChange, timeZone }: CollectionEditorProps) {
  const t = useTranslations('dashboard.catalog.collections.editor');
  const errorText = useErrorText();
  // the manager re-keys this component per opening, so defaults are read once per editor
  const form = useZodForm({
    schema: CollectionFormSchema,
    defaultValues: collection ? collectionToForm(collection, timeZone) : emptyCollectionForm(),
  });
  const [picked, setPicked] = useState<PickedProduct[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const stored = useQuery({
    queryKey: ['catalog', 'collection-products', orgSlug, collection?.id, collection?.version],
    enabled: open && collection !== null && collection.productIds.length > 0,
    queryFn: async () => {
      if (collection === null) return [];
      const result = await collectionProductsAction({ orgSlug, collectionId: collection.id });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  });
  const products = picked ?? stored.data ?? [];

  const close = (next: boolean) => {
    if (!next) setPicked(null);
    onOpenChange(next);
  };

  const submit = async (values: CollectionFormValues) => {
    const window = windowOf(values, timeZone);
    const details = {
      name: values.name.trim(),
      description: values.description.trim() === '' ? null : values.description.trim(),
      isFeatured: values.isFeatured,
      productIds: picked ? picked.map((product) => product.id) : values.productIds,
    };
    const result = collection
      ? await saveCollectionAction({
          orgSlug,
          collectionId: collection.id,
          expectedVersion: collection.version,
          details,
          ...(window.visibleFrom !== collection.visibleFrom || window.visibleUntil !== collection.visibleUntil
            ? { window }
            : {}),
        })
      : await createCollectionAction({ orgSlug, ...details, ...window });
    if (!result.ok) {
      applyActionError(form.setError, result.error, {
        fields: FIELDS,
        mapPath: (path) => (path === 'visibleUntil' || path === 'window.visibleUntil' ? 'until' : path.replace(/^details\./, '')),
      });
      return;
    }
    toast.success(collection ? t('saved') : t('created', { name: result.data.name }));
    close(false);
  };

  const remove = async () => {
    if (!collection) return;
    const result = await deleteCollectionAction({
      orgSlug,
      collectionId: collection.id,
      expectedVersion: collection.version,
    });
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    toast.success(t('deleted', { name: collection.name }));
    setConfirmDelete(false);
    close(false);
  };

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent side="right" className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{collection ? t('editTitle', { name: collection.name }) : t('newTitle')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>
        <Form form={form} onSubmit={submit} className="gap-5 px-1 py-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('name')}</FormLabel>
                <FormControl>
                  <Input {...field} maxLength={COLLECTION_NAME_MAX_LENGTH} placeholder={t('namePlaceholder')} />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('descriptionLabel')}</FormLabel>
                <FormControl>
                  <Textarea {...field} rows={3} maxLength={COLLECTION_DESCRIPTION_MAX_LENGTH} />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {(['from', 'until'] as const).map((name) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{t(name)}</FormLabel>
                    <FormControl>
                      <DatePicker
                        value={field.value}
                        onValueChange={field.onChange}
                        invalid={fieldState.invalid}
                        labels={{ placeholder: t(name === 'from' ? 'fromPlaceholder' : 'untilPlaceholder'), clear: t('clearDate') }}
                      />
                    </FormControl>
                    <FormMessage t={errorText} />
                  </FormItem>
                )}
              />
            ))}
          </div>
          <FormDescription className="-mt-3">{t('windowHint')}</FormDescription>
          <FormField
            control={form.control}
            name="isFeatured"
            render={({ field }) => (
              <Switch checked={field.value} onCheckedChange={field.onChange} label={t('featured')} description={t('featuredHint')} />
            )}
          />
          <section aria-label={t('products')} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t('products')}</h3>
            {stored.isLoading ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            ) : (
              <ProductPicker
                orgSlug={orgSlug}
                value={products}
                onChange={(next) => {
                  setPicked(next);
                  form.setValue(
                    'productIds',
                    next.map((product) => product.id),
                    { shouldDirty: true },
                  );
                }}
              />
            )}
          </section>
          <RootError errorText={errorText} />
          <SheetFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            {collection ? (
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                {t('delete')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => close(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                {collection ? t('save') : t('create')}
              </Button>
            </div>
          </SheetFooter>
        </Form>
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t('deleteTitle', { name: collection?.name ?? '' })}
          description={t('deleteDescription')}
          confirmLabel={t('delete')}
          destructive
          onConfirm={remove}
        />
      </SheetContent>
    </Sheet>
  );
}
