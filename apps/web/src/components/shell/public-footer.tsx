import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { FOOTER_NAV, type PublicLink } from '@/navigation/areas';
import { BrandLockup } from './brand-mark';

function FooterColumn({
  title,
  links,
}: {
  readonly title: string;
  readonly links: readonly (PublicLink<string> & { readonly label: string })[];
}) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.key}>
            <Link
              href={link.href as Route}
              className="rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The copyright year comes from the caller (the request clock), keeping this component pure. */
export async function PublicFooter({ year }: { readonly year: number }) {
  const [t, tDiscover, tBusiness, tCommon] = await Promise.all([
    getTranslations('nav.footer'),
    getTranslations('nav.footer.discover'),
    getTranslations('nav.footer.business'),
    getTranslations('common'),
  ]);
  return (
    <footer className="mt-16 border-t border-border bg-muted/30">
      <div className="mx-auto grid w-full max-w-screen-xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[2fr_1fr_1fr]">
        <div className="space-y-3">
          <BrandLockup name={tCommon('appName')} />
          <p className="max-w-md text-sm text-muted-foreground">{t('about')}</p>
        </div>
        <FooterColumn
          title={tDiscover('title')}
          links={FOOTER_NAV.discover.map((link) => ({ ...link, label: tDiscover(link.key) }))}
        />
        <FooterColumn
          title={tBusiness('title')}
          links={FOOTER_NAV.business.map((link) => ({ ...link, label: tBusiness(link.key) }))}
        />
      </div>
      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-screen-xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
          {t('copyright', { year })}
        </p>
      </div>
    </footer>
  );
}
