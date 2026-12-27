import { type ReactNode } from 'react';
import { PublicFooter } from '@/components/shell/public-footer';
import { PublicHeader } from '@/components/shell/public-header';
import { SkipLink } from '@/components/shell/skip-link';
import { yearIn } from '@/i18n/format';
import { requestNow } from '@/server/request-time';

/** The marketplace frame: header with search, language, theme and account entry; footer. */
export default async function PublicLayout({ children }: { readonly children: ReactNode }) {
  const now = await requestNow();
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <PublicFooter year={yearIn(now)} />
    </div>
  );
}
