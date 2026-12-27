import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ComingSoon } from '@/components/states/coming-soon';
import { PUBLIC_NAV } from '@/navigation/areas';

type PublicSectionProps = PageProps<'/[...segments]'>;

async function labelFor(segments: readonly string[]): Promise<string | null> {
  const link = PUBLIC_NAV.find((candidate) => candidate.href === `/${segments.join('/')}`);
  if (!link) return null;
  return (await getTranslations('nav.public.items'))(link.key);
}

export async function generateMetadata({ params }: PublicSectionProps): Promise<Metadata> {
  const label = await labelFor((await params).segments);
  return label ? { title: label, robots: { index: false } } : {};
}

/**
 * Public header links whose pages arrive with the marketplace surface. Anything not in the public
 * navigation is a 404; real pages added later take precedence over this catch-all.
 */
export default async function PublicSectionPage({ params }: PublicSectionProps) {
  const label = await labelFor((await params).segments);
  if (!label) notFound();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4">
      <ComingSoon page={label} />
    </div>
  );
}
