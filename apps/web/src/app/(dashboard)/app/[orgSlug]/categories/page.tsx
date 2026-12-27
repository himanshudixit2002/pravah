import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { CategoryTreeEditor } from '@/features/catalog/categories/category-tree-editor';
import { loadCategoriesPage } from '@/features/catalog/server/load';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.catalog.categories');
  return { title: t('title') };
}

/** The category tree; read-only for members who may view but not manage products. */
export default async function CategoriesPage({ params }: PageProps<'/app/[orgSlug]/categories'>) {
  const { orgSlug } = await params;
  const [data, t] = await Promise.all([
    loadCategoriesPage(orgSlug),
    getTranslations('dashboard.catalog.categories'),
  ]);
  return (
    <PageShell
      title={t('title')}
      description={data.permissions.manage ? t('description') : t('readOnly')}
    >
      <CategoryTreeEditor
        orgSlug={orgSlug}
        categories={data.categories}
        canManage={data.permissions.manage}
      />
    </PageShell>
  );
}
