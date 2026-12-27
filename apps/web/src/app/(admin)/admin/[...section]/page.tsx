import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ComingSoon } from '@/components/states/coming-soon';
import { activeItemKey } from '@/navigation/access';
import { ADMIN_ITEMS, isKnownAdminPath } from '@/navigation/areas';

type SectionProps = PageProps<'/admin/[...section]'>;

async function labelFor(section: readonly string[]): Promise<string | null> {
  if (!isKnownAdminPath(section)) return null;
  const key = activeItemKey(ADMIN_ITEMS, section.join('/'));
  if (!key) return null;
  return (await getTranslations('nav.admin.items'))(key);
}

export async function generateMetadata({ params }: SectionProps): Promise<Metadata> {
  const label = await labelFor((await params).section);
  return label ? { title: label } : {};
}

/** Registered admin sections without a page yet (the admin surface replaces them). */
export default async function AdminSectionPage({ params }: SectionProps) {
  const label = await labelFor((await params).section);
  if (!label) notFound();
  return (
    <PageShell title={label}>
      <ComingSoon page={label} />
    </PageShell>
  );
}
