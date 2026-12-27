import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { PageShell } from '@/components/page-shell';
import { PlanGate, requireFinancePage } from '@/features/accounting/server/page';
import { fiscalYearOf, readRange } from '@/features/accounting/shared/dates';
import { financePaths } from '@/features/accounting/shared/paths';
import { loadPartyStatement, PartyStatementView } from '@/features/accounting/views/ledgers-views';

type Props = PageProps<'/app/[orgSlug]/accounting/ledgers/[partyType]/[partyId]'>;

const ParamsSchema = z.object({ partyType: z.enum(['customer', 'vendor']), partyId: z.uuid() });
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** `/accounting/ledgers/[partyType]/[partyId]`: one customer's or vendor's statement. */
export default async function PartyStatementPage({ params, searchParams }: Props) {
  const [raw, query] = await Promise.all([params, searchParams]);
  const parsed = ParamsSchema.safeParse(raw);
  if (!parsed.success) notFound();
  const { partyType, partyId } = parsed.data;
  const [context, t, tRoot] = await Promise.all([
    requireFinancePage(raw.orgSlug),
    getTranslations('dashboard.accounting.ledgers'),
    getTranslations('dashboard.accounting'),
  ]);
  const year = fiscalYearOf(context.today, context.fiscalYearStartMonth);
  const range = readRange(
    { from: one(query.from), to: one(query.to) },
    { from: year.from, to: context.today },
  );
  const data = await loadPartyStatement(context, partyType, partyId, range);
  const paths = financePaths(raw.orgSlug).accounting;
  return (
    <PageShell
      title={t('statementTitle', { name: data.name })}
      breadcrumbs={[
        { label: tRoot('title'), href: paths.overview() },
        { label: t('title'), href: paths.ledgers(partyType) },
        { label: data.name },
      ]}
    >
      <PlanGate context={context} feature="accounting.basic">
        <PartyStatementView context={context} partyType={partyType} data={data} range={range} />
      </PlanGate>
    </PageShell>
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const raw = await params;
  const parsed = ParamsSchema.safeParse(raw);
  if (!parsed.success) return {};
  const t = await getTranslations('dashboard.accounting.ledgers');
  return { title: t(`party.${parsed.data.partyType}`) };
}
