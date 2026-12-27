import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { requireFinancePage } from '@/features/accounting/server/page';
import { fiscalYearOf, readRange } from '@/features/accounting/shared/dates';
import { loadPartyStatement } from '@/features/accounting/views/ledgers-views';
import { PDF_LOCALE, pdfResponse, renderTablePdf } from '@/features/reports/server/pdf';

const ParamsSchema = z.object({ partyType: z.enum(['customer', 'vendor']), partyId: z.uuid() });

/**
 * The party statement as a PDF (same data as the page, en-IN labels: the PDF fonts cannot draw
 * Devanagari). Members only, `ledger.view`; RLS re-checks every row.
 */
export async function GET(
  request: Request,
  { params }: RouteContext<'/app/[orgSlug]/accounting/ledgers/[partyType]/[partyId]/pdf'>,
) {
  const raw = await params;
  const parsed = ParamsSchema.safeParse(raw);
  if (!parsed.success) notFound();
  const context = await requireFinancePage(raw.orgSlug);
  if (!context.features['accounting.basic']) notFound();
  const { partyType, partyId } = parsed.data;
  const url = new URL(request.url);
  const year = fiscalYearOf(context.today, context.fiscalYearStartMonth);
  const range = readRange(
    {
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
    },
    { from: year.from, to: context.today },
  );
  const [data, t] = await Promise.all([
    loadPartyStatement(context, partyType, partyId, range),
    getTranslations({ locale: PDF_LOCALE, namespace: 'dashboard.accounting.ledgers' }),
  ]);
  const { statement } = data;
  const bytes = await renderTablePdf(
    {
      title: t('statementTitle', { name: data.name }),
      subtitle: t('pdfSubtitle', { from: statement.from, to: statement.to }),
      columns: [
        { key: 'date', label: t('columns.date'), weight: 0.9 },
        { key: 'number', label: t('columns.number'), weight: 1.1 },
        { key: 'narration', label: t('columns.narration'), weight: 2.4, wrap: true },
        { key: 'debit', label: t('columns.debit'), kind: 'money' },
        { key: 'credit', label: t('columns.credit'), kind: 'money' },
        { key: 'balance', label: t('columns.balance'), kind: 'money' },
      ],
      rows: [
        {
          date: statement.from,
          number: '',
          narration: t('opening'),
          debit: null,
          credit: null,
          balance: statement.openingBalance,
        },
        ...statement.lines.map((line) => ({
          date: line.journalDate,
          number: line.journalNumber ?? t('unnumbered'),
          narration: line.narration,
          debit: line.debit.amount === '0' ? null : line.debit,
          credit: line.credit.amount === '0' ? null : line.credit,
          balance: line.runningBalance,
        })),
      ],
      totals: {
        date: '',
        number: '',
        narration: t('closing', { date: statement.to }),
        debit: null,
        credit: null,
        balance: statement.closingBalance,
      },
    },
    {
      organization: context.actor.organization.displayName,
      generatedAt: context.container.platform.clock.now(),
      timeZone: context.timeZone,
    },
  );
  return pdfResponse(bytes, `statement-${partyType}-${statement.from}-${statement.to}`);
}
