import {
  type Gstr1DocumentDto,
  type Gstr1SummaryDto,
  type Gstr3bSummaryDto,
  type TaxHeadsDto,
} from '@pravah/tax';
import { type MoneyJson } from '@pravah/kernel';
import {
  addMonths,
  isMonthKey,
  monthKeyOf,
  recentMonths,
} from '@/features/accounting/shared/dates';
import { sumMinor } from '@/features/accounting/shared/money';

/**
 * View models of the GST screen. Returns are monthly; the default period is the previous month,
 * the one a business files in the current month (GSTR-1 by the 11th, GSTR-3B by the 20th).
 */
export function defaultGstPeriod(today: string): string {
  return monthKeyOf(addMonths(`${monthKeyOf(today)}-01`, -1));
}

export function readGstPeriod(raw: string | undefined, today: string): string {
  return isMonthKey(raw) && raw <= monthKeyOf(today) ? raw : defaultGstPeriod(today);
}

/** The last twelve months (newest first), for the period picker. */
export function gstPeriodChoices(today: string): string[] {
  return recentMonths(monthKeyOf(today), 13);
}

export const GSTR1_SECTIONS = ['b2b', 'b2cl', 'b2cs', 'exports', 'cdnr', 'cdnur', 'nil'] as const;
export type Gstr1Section = (typeof GSTR1_SECTIONS)[number];

export interface Gstr1SectionRow {
  readonly section: Gstr1Section;
  readonly documents: number;
  readonly taxable: MoneyJson;
  readonly tax: MoneyJson;
}

const ZERO = (currency: string): MoneyJson => ({ amount: '0', currency });

function headsTax(heads: TaxHeadsDto): string {
  return sumMinor([heads.igst.amount, heads.cgst.amount, heads.sgst.amount, heads.cess.amount]);
}

/** Documents, taxable value and tax per GSTR-1 table, from the summary's sections. */
export function gstr1SectionRows(summary: Gstr1SummaryDto, currency = 'INR'): Gstr1SectionRow[] {
  const docsOf = (groups: readonly { readonly documents: readonly Gstr1DocumentDto[] }[]) =>
    groups.flatMap((group) => group.documents);
  const totalDocs = (docs: readonly Gstr1DocumentDto[]) => ({
    documents: docs.length,
    taxable: {
      amount: sumMinor(docs.flatMap((doc) => doc.items.map((item) => item.taxable.amount))),
      currency,
    },
    tax: {
      amount: sumMinor(docs.flatMap((doc) => doc.items.map((item) => headsTax(item)))),
      currency,
    },
  });
  const b2cs = {
    documents: summary.b2cs.length,
    taxable: { amount: sumMinor(summary.b2cs.map((row) => row.taxable.amount)), currency },
    tax: { amount: sumMinor(summary.b2cs.map((row) => headsTax(row))), currency },
  };
  const nil = {
    documents: summary.nil.length,
    taxable: {
      amount: sumMinor(
        summary.nil.flatMap((row) => [row.nilRated.amount, row.exempt.amount, row.nonGst.amount]),
      ),
      currency,
    },
    tax: ZERO(currency),
  };
  return [
    { section: 'b2b', ...totalDocs(docsOf(summary.b2b)) },
    { section: 'b2cl', ...totalDocs(docsOf(summary.b2cl)) },
    { section: 'b2cs', ...b2cs },
    { section: 'exports', ...totalDocs(summary.exports) },
    { section: 'cdnr', ...totalDocs(docsOf(summary.cdnr)) },
    { section: 'cdnur', ...totalDocs(summary.cdnur) },
    { section: 'nil', ...nil },
  ];
}

export const GSTR3B_HEADS = ['igst', 'cgst', 'sgst', 'cess'] as const;

/** Total tax to pay in cash this month (after the input tax credit set-off). */
export function cashPayable(summary: Gstr3bSummaryDto): MoneyJson {
  return {
    amount: sumMinor(GSTR3B_HEADS.map((head) => summary.payable[head].netPayable.amount)),
    currency: summary.payable.igst.netPayable.currency,
  };
}

export type ChecklistState = 'done' | 'attention' | 'blocked';

export interface ChecklistItem {
  readonly key: 'gstin' | 'documents' | 'approvals' | 'reconciled' | 'locked' | 'gstr1' | 'gstr3b';
  readonly state: ChecklistState;
  readonly count?: number;
}

export interface ChecklistFacts {
  readonly hasGstin: boolean;
  readonly documentCount: number;
  readonly pendingApprovals: number | null;
  readonly unmatchedLines: number | null;
  readonly periodLocked: boolean | null;
  readonly composition: boolean;
}

/**
 * What to finish before filing the month: a GSTIN on file, the period's documents, no journals
 * waiting for approval, bank lines matched, the month locked, then GSTR-1 (export the JSON) and
 * GSTR-3B (pay the cash liability). Composition dealers file CMP-08/GSTR-4 instead of 1 and 3B.
 */
export function filingChecklist(facts: ChecklistFacts): ChecklistItem[] {
  const unknownIsAttention = (
    value: number | null,
    done: (count: number) => boolean,
  ): ChecklistState => (value === null ? 'attention' : done(value) ? 'done' : 'attention');
  const items: ChecklistItem[] = [
    { key: 'gstin', state: facts.hasGstin ? 'done' : 'blocked' },
    {
      key: 'documents',
      state: facts.documentCount > 0 ? 'done' : 'attention',
      count: facts.documentCount,
    },
    {
      key: 'approvals',
      state: unknownIsAttention(facts.pendingApprovals, (count) => count === 0),
      count: facts.pendingApprovals ?? 0,
    },
    {
      key: 'reconciled',
      state: unknownIsAttention(facts.unmatchedLines, (count) => count === 0),
      count: facts.unmatchedLines ?? 0,
    },
    { key: 'locked', state: facts.periodLocked === true ? 'done' : 'attention' },
  ];
  if (!facts.composition) {
    items.push(
      { key: 'gstr1', state: facts.hasGstin ? 'attention' : 'blocked' },
      { key: 'gstr3b', state: 'attention' },
    );
  }
  return items;
}

/** The GSTN file name convention: `GSTR1_<GSTIN>_<MMYYYY>.json`. */
export function gstr1FileName(gstin: string, period: string): string {
  const [year = '', month = ''] = period.split('-');
  return `GSTR1_${gstin}_${month}${year}.json`;
}
