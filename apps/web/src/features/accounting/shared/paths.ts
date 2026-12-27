import type { Route } from 'next';

/**
 * Links between the finance screens and to the documents a ledger line came from. Every number on
 * a report drills down through these: account → general ledger, journal → journal detail,
 * source document → the page that owns it.
 */
function base(orgSlug: string): string {
  return `/app/${encodeURIComponent(orgSlug)}`;
}

function withQuery(path: string, query: Readonly<Record<string, string | null | undefined>>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, value);
  }
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}

export type PartyType = 'customer' | 'vendor';

export const REPORT_KEYS = [
  'profit-and-loss',
  'balance-sheet',
  'cash-flow',
  'trial-balance',
  'general-ledger',
  'day-book',
  'sales-register',
  'purchase-register',
  'tax-summary',
  'expenses-by-category',
  'receivables-aging',
  'payables-aging',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export function isReportKey(value: string): value is ReportKey {
  return (REPORT_KEYS as readonly string[]).includes(value);
}

export function financePaths(orgSlug: string) {
  const root = base(orgSlug);
  const accounting = `${root}/accounting`;
  return {
    accounting: {
      overview: () => accounting as Route,
      chart: () => `${accounting}/chart` as Route,
      journals: (query: Readonly<Record<string, string | null | undefined>> = {}) =>
        withQuery(`${accounting}/journals`, query),
      newJournal: () => `${accounting}/journals/new` as Route,
      journal: (journalId: string) =>
        `${accounting}/journals/${encodeURIComponent(journalId)}` as Route,
      recurring: () => `${accounting}/journals/recurring` as Route,
      banking: () => `${accounting}/banking` as Route,
      importStatement: (bankAccountId?: string) =>
        withQuery(`${accounting}/banking/import`, { bankAccountId }),
      reconcile: (bankAccountId: string) =>
        `${accounting}/banking/${encodeURIComponent(bankAccountId)}/reconcile` as Route,
      periods: () => `${accounting}/periods` as Route,
      budgets: (fiscalYearId?: string) => withQuery(`${accounting}/budgets`, { fy: fiscalYearId }),
      assets: () => `${accounting}/assets` as Route,
      asset: (assetId: string) => `${accounting}/assets/${encodeURIComponent(assetId)}` as Route,
      ledgers: (partyType: PartyType = 'customer') =>
        withQuery(`${accounting}/ledgers`, { party: partyType }),
      partyStatement: (
        partyType: PartyType,
        partyId: string,
        range?: { readonly from: string; readonly to: string },
      ) =>
        withQuery(
          `${accounting}/ledgers/${partyType}/${encodeURIComponent(partyId)}`,
          range ? { from: range.from, to: range.to } : {},
        ),
      partyStatementPdf: (
        partyType: PartyType,
        partyId: string,
        range: { readonly from: string; readonly to: string },
      ) =>
        withQuery(`${accounting}/ledgers/${partyType}/${encodeURIComponent(partyId)}/pdf`, {
          from: range.from,
          to: range.to,
        }),
    },
    reports: {
      center: () => `${root}/reports` as Route,
      report: (key: ReportKey, query: Readonly<Record<string, string | null | undefined>> = {}) =>
        withQuery(`${root}/reports/${key}`, query),
      export: (
        key: ReportKey,
        format: 'csv' | 'pdf',
        query: Readonly<Record<string, string | null | undefined>> = {},
      ) => withQuery(`${root}/reports/${key}/export`, { ...query, format }),
      generalLedger: (accountId: string, range: { readonly from: string; readonly to: string }) =>
        withQuery(`${root}/reports/general-ledger`, {
          account: accountId,
          from: range.from,
          to: range.to,
        }),
      run: (reportId: string) => `${root}/reports/run/${encodeURIComponent(reportId)}` as Route,
    },
    gst: (period?: string, tab?: string) => withQuery(`${root}/gst`, { period, tab }),
    billing: () => `${root}/billing` as Route,
  };
}

export type FinancePaths = ReturnType<typeof financePaths>;

/**
 * Journal source types whose source id is the id of a document with its own dashboard page
 * (accounting's posting rules and use cases set them). Payments, stock movements, rewards and
 * internal journals (manual, recurring, closing) link to the journal only.
 */
const SOURCE_PAGES: Readonly<Record<string, (root: string, id: string) => string>> = {
  invoice: (root, id) => `${root}/sales/invoices/${id}`,
  vendor_bill: (root, id) => `${root}/purchasing/bills/${id}`,
  fixed_asset_purchase: (root, id) => `${root}/accounting/assets/${id}`,
  fixed_asset_disposal: (root, id) => `${root}/accounting/assets/${id}`,
  reversal: (root, id) => `${root}/accounting/journals/${id}`,
};

/** The page of the document a journal came from, when the dashboard has one. */
export function sourceDocumentPath(
  orgSlug: string,
  sourceType: string | null,
  sourceId: string | null,
): Route | null {
  if (sourceType === null || sourceId === null) return null;
  const page = SOURCE_PAGES[sourceType];
  return page ? (page(base(orgSlug), encodeURIComponent(sourceId)) as Route) : null;
}
