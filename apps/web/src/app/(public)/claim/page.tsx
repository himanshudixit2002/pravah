import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { env } from '@/env';
import { ClaimEntry } from '@/features/public/claim/claim-entry';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { isSignedIn } from '@/features/public/data/personal';
import { loadBusinessProfile } from '@/features/public/data/queries';
import { isoDateIn, parseClaimParams } from '@/features/public/model/claim-schemas';
import { PUBLIC_PATHS } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';
import { requestNow } from '@/server/request-time';
import { getNonce } from '@/server/security/nonce';

type ClaimPageProps = PageProps<'/claim'>;

function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public.claim');
  return buildPageMetadata({ title: t('title'), description: t('description'), path: PUBLIC_PATHS.claim });
}

/** `/claim`: claim vouchers and draw entries with an invoice (QR, invoice details or an upload). */
export default async function ClaimPage({ searchParams }: ClaimPageProps) {
  const [t, params] = await Promise.all([getTranslations('public.claim'), searchParams]);
  const { method, businessSlug } = parseClaimParams({ method: first(params.method), business: first(params.business) });
  const [profile, signedIn, now, nonce] = await Promise.all([
    businessSlug ? loadBusinessProfile(businessSlug) : Promise.resolve(null),
    isSignedIn(),
    requestNow(),
    getNonce(),
  ]);
  return (
    <>
      <PublicPageHeader title={t('title')} description={t('description')} />
      <PublicPageBody>
        <ClaimEntry
          initialMethod={method}
          initialBusiness={profile ? { slug: profile.slug, name: profile.name } : null}
          signedIn={signedIn}
          today={isoDateIn(now, DEFAULT_TIMEZONE)}
          captcha={{ siteKey: env.TURNSTILE_SITE_KEY ?? null, ...(nonce ? { nonce } : {}) }}
        />
      </PublicPageBody>
    </>
  );
}
