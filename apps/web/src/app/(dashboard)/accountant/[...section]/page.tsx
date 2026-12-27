import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ComingSoon } from '@/components/states/coming-soon';
import { activeItemKey } from '@/navigation/access';
import { ACCOUNTANT_NAV, isKnownAccountantPath } from '@/navigation/areas';

type SectionProps = PageProps<'/accountant/[...section]'>;

async function labelFor(section: readonly string[]): Promise<string | null> {
  if (!isKnownAccountantPath(section)) return null;
  const key = activeItemKey(ACCOUNTANT_NAV, section.join('/'));
  if (!key) return null;
  return (await getTranslations('nav.accountant.items'))(key);
}

export async function generateMetadata({ params }: SectionProps): Promise<Metadata> {
  const label = await labelFor((await params).section);
  return label ? { title: label } : {};
}

/** Registered workspace sections without a page yet (the company surface replaces them). */
export default async function AccountantSectionPage({ params }: SectionProps) {
  const label = await labelFor((await params).section);
  if (!label) notFound();
  return (
    <PageShell title={label}>
      <ComingSoon page={label} />
    </PageShell>
  );
}
