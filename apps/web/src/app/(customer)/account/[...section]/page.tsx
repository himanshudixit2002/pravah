import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { ComingSoon } from '@/components/states/coming-soon';
import { activeItemKey } from '@/navigation/access';
import { ACCOUNT_NAV, isKnownAccountPath } from '@/navigation/areas';

type SectionProps = PageProps<'/account/[...section]'>;

async function labelFor(section: readonly string[]): Promise<string | null> {
  if (!isKnownAccountPath(section)) return null;
  const key = activeItemKey(ACCOUNT_NAV, section.join('/'));
  if (!key) return null;
  return (await getTranslations('nav.account.items'))(key);
}

export async function generateMetadata({ params }: SectionProps): Promise<Metadata> {
  const label = await labelFor((await params).section);
  return label ? { title: label } : {};
}

/** Registered account sections without a page yet (the customer surface replaces them). */
export default async function AccountSectionPage({ params }: SectionProps) {
  const label = await labelFor((await params).section);
  if (!label) notFound();
  return (
    <PageShell title={label}>
      <ComingSoon page={label} />
    </PageShell>
  );
}
