import { formatNumber } from '@/i18n/format';
import { cn } from '@/lib/cn';
import { Check, Minus } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { type PricingTable } from '../model/pricing';
import { PlanCards } from './plan-cards';

const HIGHLIGHTS_PER_PLAN = 4;

/** The features each plan adds over the one before it, so cards read as an upgrade path. */
function newFeaturesByPlan(table: PricingTable) {
  return table.plans.map((plan, index) => {
    const previous = new Set(index > 0 ? (table.plans[index - 1]?.features ?? []) : []);
    return { code: plan.code, features: plan.features.filter((feature) => !previous.has(feature)).slice(0, HIGHLIGHTS_PER_PLAN) };
  });
}

/** `/pricing`: plan cards and the full comparison table, straight from billing-plans. */
export async function PricingView({ table }: { readonly table: PricingTable }) {
  const [t, tFeatures, tLimits, locale] = await Promise.all([
    getTranslations('public.pricing'),
    getTranslations('dashboard.features'),
    getTranslations('dashboard.limits'),
    getLocale(),
  ]);
  if (table.plans.length === 0) {
    return <EmptyPageState title={t('empty.title')} description={t('empty.description')} />;
  }
  const highlights = Object.fromEntries(
    newFeaturesByPlan(table).map(({ code, features }) => [code, features.map((feature) => tFeatures(feature))]),
  );
  const yes = (
    <>
      <Check aria-hidden="true" className="mx-auto size-5 text-success" />
      <span className="sr-only">{t('included')}</span>
    </>
  );
  const no = (
    <>
      <Minus aria-hidden="true" className="mx-auto size-5 text-muted-foreground/60" />
      <span className="sr-only">{t('notIncluded')}</span>
    </>
  );
  return (
    <div className="space-y-16">
      <PlanCards plans={table.plans} highlights={highlights} />
      <section aria-labelledby="compare-heading" className="space-y-4">
        <h2 id="compare-heading" className="font-display text-2xl font-bold tracking-tight text-foreground">
          {t('compare')}
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <caption className="sr-only">{t('compare')}</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="px-4 py-3 text-left font-semibold text-muted-foreground">
                  {t('feature')}
                </th>
                {table.plans.map((plan) => (
                  <th key={plan.code} scope="col" className={cn('px-4 py-3 text-center font-semibold', plan.highlighted ? 'text-primary' : 'text-foreground')}>
                    {plan.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="bg-muted/50">
                <th scope="rowgroup" colSpan={table.plans.length + 1} className="px-4 py-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t('limits')}
                </th>
              </tr>
              {table.limits.map((row) => (
                <tr key={row.limit} className="border-b border-border last:border-0">
                  <th scope="row" className="px-4 py-3 text-left font-normal text-foreground">
                    {tLimits(row.limit)}
                  </th>
                  {row.cells.map((cell, index) => (
                    <td key={table.plans[index]?.code ?? index} className="px-4 py-3 text-center tabular-nums">
                      {cell.kind === 'unlimited' ? t('unlimited') : formatNumber(cell.value, { locale })}
                    </td>
                  ))}
                </tr>
              ))}
              {table.features.map((section) => [
                <tr key={`${section.group}-heading`} className="bg-muted/50">
                  <th scope="rowgroup" colSpan={table.plans.length + 1} className="px-4 py-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t(`groups.${section.group}`)}
                  </th>
                </tr>,
                ...section.rows.map((row) => (
                  <tr key={row.feature} className="border-b border-border last:border-0">
                    <th scope="row" className="px-4 py-3 text-left font-normal text-foreground">
                      {tFeatures(row.feature)}
                    </th>
                    {row.included.map((included, index) => (
                      <td key={table.plans[index]?.code ?? index} className="px-4 py-3 text-center">
                        {included ? yes : no}
                      </td>
                    ))}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">{t('taxNote')}</p>
      </section>
    </div>
  );
}
