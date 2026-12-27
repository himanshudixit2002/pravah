import { Lock } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/cn';
import { type FinanceContext } from '../server/scope';
import { financePaths } from '../shared/paths';

export const ACCOUNTING_SECTIONS = [
  'overview',
  'chart',
  'journals',
  'banking',
  'periods',
  'budgets',
  'assets',
  'ledgers',
] as const;
export type AccountingSection = (typeof ACCOUNTING_SECTIONS)[number];

/** Which plan tier each section needs to be fully usable (ADR-0080). */
const SECTION_FEATURE: Partial<
  Record<AccountingSection, 'accounting.full' | 'accounting.advanced'>
> = {
  banking: 'accounting.full',
  periods: 'accounting.full',
  budgets: 'accounting.advanced',
  assets: 'accounting.advanced',
};

function hrefFor(
  paths: ReturnType<typeof financePaths>['accounting'],
  section: AccountingSection,
): Route {
  switch (section) {
    case 'overview':
      return paths.overview();
    case 'chart':
      return paths.chart();
    case 'journals':
      return paths.journals();
    case 'banking':
      return paths.banking();
    case 'periods':
      return paths.periods();
    case 'budgets':
      return paths.budgets();
    case 'assets':
      return paths.assets();
    case 'ledgers':
      return paths.ledgers();
  }
}

/**
 * The accounting area's own navigation under the page header: a scrollable row of links on
 * phones, with a lock on sections the plan does not include (they open the upgrade prompt).
 */
export async function AccountingNav({
  context,
  active,
}: {
  readonly context: FinanceContext;
  readonly active: AccountingSection;
}) {
  const t = await getTranslations('dashboard.accounting.nav');
  const paths = financePaths(context.orgSlug).accounting;
  const sections = ACCOUNTING_SECTIONS.filter(
    (section) => section !== 'banking' || context.can.reconcile || context.can.view,
  );
  return (
    <nav aria-label={t('label')} className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 px-1 pb-1">
        {sections.map((section) => {
          const feature = SECTION_FEATURE[section];
          const locked = feature !== undefined && !context.features[feature];
          const current = section === active;
          return (
            <li key={section}>
              <Link
                href={hrefFor(paths, section)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors duration-fast pointer-coarse:min-h-11',
                  current
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {t(section)}
                {locked ? (
                  <>
                    <Lock aria-hidden="true" className="size-3.5" />
                    <span className="sr-only">{t('locked')}</span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
