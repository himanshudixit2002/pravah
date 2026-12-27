import { cn } from '@/lib/cn';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { purchasingRoutes, type PurchasingSection } from '../routes';

const SECTIONS: readonly PurchasingSection[] = ['overview', 'orders', 'bills', 'vendors', 'expenses'];

/** The purchasing screens as tabs under the page header. */
export async function PurchasingNav({
  orgSlug,
  active,
}: {
  readonly orgSlug: string;
  readonly active: PurchasingSection;
}) {
  const t = await getTranslations('dashboard.purchasing.nav');
  return (
    <nav aria-label={t('label')} className="-mb-px overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-border">
        {SECTIONS.map((section) => (
          <li key={section}>
            <Link
              href={purchasingRoutes[section](orgSlug)}
              aria-current={section === active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                section === active
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t(section)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
