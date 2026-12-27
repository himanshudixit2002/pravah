import { cn } from '@/lib/cn';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { inventoryRoutes, type InventorySection } from '../routes';

const SECTIONS: readonly InventorySection[] = ['stock', 'movements', 'transfers', 'batches', 'valuation'];

/** The inventory screens as tabs under the page header (links, so each screen has its own URL). */
export async function InventoryNav({
  orgSlug,
  active,
}: {
  readonly orgSlug: string;
  readonly active: InventorySection;
}) {
  const t = await getTranslations('dashboard.inventory.nav');
  return (
    <nav aria-label={t('label')} className="-mb-px overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-border">
        {SECTIONS.map((section) => (
          <li key={section}>
            <Link
              href={inventoryRoutes[section](orgSlug)}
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
