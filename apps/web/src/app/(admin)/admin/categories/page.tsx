import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { CategoryTree } from '@/features/admin/categories/category-tree';
import { adminQuery } from '@/features/admin/server/scope';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin.items');
  return { title: t('categories') };
}

/** `/admin/categories`: the platform category taxonomy (hidden categories included). */
export default async function AdminCategoriesPage() {
  const [taxonomy, t, tNav] = await Promise.all([
    adminQuery(({ platformAdmin, ctx }) =>
      platformAdmin.queries.listCategoryTaxonomy.execute({ includeInactive: true }, ctx),
    ),
    getTranslations('admin.categories'),
    getTranslations('nav.admin.items'),
  ]);
  return (
    <PageShell title={tNav('categories')} description={t('description')}>
      <CategoryTree nodes={taxonomy.nodes} />
    </PageShell>
  );
}
