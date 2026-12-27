import 'server-only';
import { KIND_RULES } from '@pravah/files';
import { getPlatform } from '@/server/platform';
import type { ProductFormValues } from '../product-form/form-model';
import { ProductEditor } from '../product-form/product-editor';
import type { ProductEditorData } from './load';

/** Image uploads the editor offers (the files module enforces the same rule on the server). */
const IMAGE_RULES = {
  accept: [...KIND_RULES.image.contentTypes],
  maxBytes: KIND_RULES.image.maxBytes,
};

/** The editor with everything the server loaded; shared by the new and the edit page. */
export function ProductEditorView({
  orgSlug,
  data,
  initialValues,
}: {
  readonly orgSlug: string;
  readonly data: ProductEditorData;
  readonly initialValues: ProductFormValues;
}) {
  const archived = data.product?.status === 'archived';
  return (
    <ProductEditor
      orgSlug={orgSlug}
      product={data.product}
      initialValues={initialValues}
      categories={data.categories}
      collections={data.collections}
      taxSlabs={data.taxSlabs}
      uploadRules={IMAGE_RULES}
      canManage={data.permissions.manage && !archived}
      canPublish={data.permissions.publish}
      showcase={data.showcase}
      currency={data.currency}
      timeZone={data.timeZone}
      now={getPlatform().clock.now().toISOString()}
    />
  );
}
