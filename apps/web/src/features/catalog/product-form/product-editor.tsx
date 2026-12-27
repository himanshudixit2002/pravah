'use client';

import type { ProductDto } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import { Form, useZodForm } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { ActionError } from '@/lib/actions/action-result';
import { applyActionError } from '@/lib/actions/apply-action-error';
import type { CategoryOption } from '../categories/category-tree';
import type { CollectionOption } from '../collections/collection-window';
import { catalogRoutes } from '../routes';
import { createProductAction, saveProductAction } from '../server/product-actions';
import type { StepFailure } from '../server/save-product';
import { RootError } from '../shared/root-error';
import { useErrorText } from '../shared/use-error-text';
import { formPathFor, isProductFormPath } from './error-paths';
import {
  ProductFormSchema,
  isEmptyPlan,
  planUpdate,
  productToForm,
  toCreateInput,
  type ProductFormValues,
} from './form-model';
import type { UploadRules } from './media-uploader';
import { AttributesSection } from './sections/attributes-section';
import { DetailsSection } from './sections/details-section';
import { MediaSection } from './sections/media-section';
import { OrganizeSection } from './sections/organize-section';
import { ShowcaseSection, StatusSection } from './sections/showcase-section';
import { TaxSection } from './sections/tax-section';
import { VariantsSection } from './sections/variants-section';

export interface ProductEditorProps {
  readonly orgSlug: string;
  /** The stored product, or `null` for a new one. */
  readonly product: ProductDto | null;
  readonly initialValues: ProductFormValues;
  readonly categories: readonly CategoryOption[];
  readonly collections: readonly CollectionOption[];
  readonly taxSlabs: readonly number[];
  readonly uploadRules: UploadRules;
  readonly canManage: boolean;
  readonly canPublish: boolean;
  readonly showcase: boolean;
  readonly currency: string;
  readonly timeZone: string;
  readonly now: string;
}

interface Base {
  readonly values: ProductFormValues;
  readonly version: number;
}

/**
 * The product form: details, media, variants and prices, tax, organisation, attributes, status
 * and showcase. A new product is created in one call; an existing one saves only the parts that
 * changed (see `planUpdate`), and a partial save keeps the unsaved parts for a retry.
 */
export function ProductEditor({
  orgSlug,
  product,
  initialValues,
  categories,
  collections,
  taxSlabs,
  uploadRules,
  canManage,
  canPublish,
  showcase,
  currency,
  timeZone,
  now,
}: ProductEditorProps) {
  const t = useTranslations('dashboard.catalog.editor');
  const tSteps = useTranslations('dashboard.catalog.editor.steps');
  const errorText = useErrorText();
  const router = useRouter();
  const form = useZodForm({ schema: ProductFormSchema, defaultValues: initialValues });
  const [base, setBase] = useState<Base | null>(
    product ? { values: initialValues, version: product.version } : null,
  );
  const idempotencyKey = useRef<string | null>(null);
  const { isDirty, isSubmitting } = form.formState;

  useEffect(() => {
    if (!isDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const showError = (error: ActionError) => {
    applyActionError(form.setError, error, { mapPath: formPathFor, fields: isProductFormPath });
    if (error.code === 'LIMIT_EXCEEDED' || error.code === 'FEATURE_NOT_IN_PLAN') {
      // never a dead end: the plan page is one click away
      toast.error(error.message, {
        action: { label: t('seePlans'), onClick: () => router.push(catalogRoutes.billing(orgSlug)) },
      });
    } else {
      toast.error(error.message);
    }
  };

  const describeFailure = (failed: StepFailure) =>
    t('partialSave', { step: tSteps(failed.step), reason: errorText(failed.code) ?? errorText('UNEXPECTED') ?? '' });

  const create = async (values: ProductFormValues) => {
    idempotencyKey.current ??= crypto.randomUUID();
    const result = await createProductAction({
      orgSlug,
      product: toCreateInput(values, currency, idempotencyKey.current),
      ...(values.isPublished ? { showcase: { published: true, featured: values.isFeatured } } : {}),
      ...(values.collectionIds.length > 0
        ? { collections: { add: values.collectionIds, remove: [] } }
        : {}),
    });
    if (!result.ok) {
      showError(result.error);
      return;
    }
    if (result.data.failed) toast.warning(describeFailure(result.data.failed));
    else toast.success(t('created', { name: result.data.product.name }));
    form.reset(values);
    router.push(catalogRoutes.product(orgSlug, result.data.product.id));
  };

  const save = async (values: ProductFormValues, current: Base, productId: string) => {
    const plan = planUpdate(values, current.values, currency);
    if (isEmptyPlan(plan)) {
      toast.info(t('noChanges'));
      return;
    }
    const result = await saveProductAction({
      orgSlug,
      productId,
      expectedVersion: current.version,
      ...(plan.details ? { details: plan.details } : {}),
      ...(plan.variants ? { structure: plan.variants } : {}),
      ...(plan.media ? { media: plan.media } : {}),
      ...(plan.showcase ? { showcase: plan.showcase } : {}),
      ...(plan.collections ? { collections: plan.collections } : {}),
    });
    if (!result.ok) {
      showError(result.error);
      return;
    }
    const { product: saved, failed } = result.data;
    if (failed === null) {
      toast.success(t('saved'));
      return;
    }
    // keep the form as typed; compare the next save with what the server now holds
    const mediaUrls = Object.fromEntries(values.media.map((item) => [item.fileId, item.previewUrl]));
    const savedCollections = failed.step === 'collections' ? current.values.collectionIds : values.collectionIds;
    setBase({
      values: productToForm(saved, { mediaUrls, collectionIds: savedCollections }),
      version: saved.version,
    });
    form.setError('root', { type: failed.code, message: describeFailure(failed) });
    toast.warning(describeFailure(failed));
  };

  const onSubmit = async (values: ProductFormValues) => {
    if (base === null || product === null) await create(values);
    else await save(values, base, product.id);
  };

  const readOnly = !canManage;

  return (
    <Form form={form} onSubmit={onSubmit} className="gap-6">
      <fieldset disabled={readOnly} className="contents">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <DetailsSection />
            <MediaSection orgSlug={orgSlug} uploadRules={uploadRules} disabled={readOnly} />
            <VariantsSection currency={currency} />
            <TaxSection orgSlug={orgSlug} slabs={taxSlabs} />
            <AttributesSection />
          </div>
          <aside className="flex min-w-0 flex-col gap-6" aria-label={t('sidebar')}>
            <StatusSection />
            <ShowcaseSection
              orgSlug={orgSlug}
              canPublish={canPublish}
              showcase={showcase}
              collections={collections}
              timeZone={timeZone}
              now={now}
            />
            <OrganizeSection categories={categories} />
          </aside>
        </div>
      </fieldset>
      <RootError errorText={errorText} />
      {readOnly ? null : (
        <div className="sticky bottom-0 z-30 -mx-1 rounded-t-xl border border-b-0 border-border bg-background/95 px-4 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {isDirty ? t('unsaved') : product ? t('upToDate') : t('newHint')}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" asChild>
                <Link href={catalogRoutes.products(orgSlug)}>{t('cancel')}</Link>
              </Button>
              <Button type="submit" loading={isSubmitting} disabled={!isDirty && product !== null}>
                {product ? t('save') : t('create')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Form>
  );
}
