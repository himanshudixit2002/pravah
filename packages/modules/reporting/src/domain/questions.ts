import {
  addDays,
  addMonths,
  endOfMonth,
  fiscalYearStart,
  startOfMonth,
  startOfWeek,
  type LocalDate,
} from './local-date';
import { type DayRange } from './period';

/** What the rule-based insights can answer. Anything else is `unknown`, never a guess. */
export const QUESTION_INTENTS = [
  'top_products',
  'top_customers',
  'sales_total',
  'collections_total',
  'low_stock',
  'receivables',
  'unknown',
] as const;
export type QuestionIntent = (typeof QUESTION_INTENTS)[number];

export const RANGE_LABELS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'last_7_days',
  'last_30_days',
  'this_year',
] as const;
export type RangeLabel = (typeof RANGE_LABELS)[number];

export interface ParsedQuestion {
  readonly intent: QuestionIntent;
  readonly rangeLabel: RangeLabel;
  readonly range: DayRange;
  readonly limit: number;
}

export const DEFAULT_ANSWER_LIMIT = 5;
export const MAX_ANSWER_LIMIT = 20;
export const MAX_QUESTION_LENGTH = 300;

type RangeRule = readonly [RangeLabel, readonly RegExp[], (today: LocalDate) => DayRange];

/** Checked in order: "last week" must win over "week". English and Hindi phrasings. */
const RANGE_RULES: readonly RangeRule[] = [
  ['yesterday', [/\byesterday\b/, /कल/], (t) => ({ from: addDays(t, -1), to: addDays(t, -1) })],
  ['today', [/\btoday\b/, /आज/], (t) => ({ from: t, to: t })],
  [
    'last_week',
    [/\blast week\b/, /पिछले (हफ्ते|सप्ताह)/],
    (t) => ({ from: addDays(startOfWeek(t), -7), to: addDays(startOfWeek(t), -1) }),
  ],
  ['this_week', [/\bthis week\b/, /इस (हफ्ते|सप्ताह)/], (t) => ({ from: startOfWeek(t), to: t })],
  [
    'last_month',
    [/\blast month\b/, /पिछले महीने/],
    (t) => ({ from: startOfMonth(addMonths(t, -1)), to: endOfMonth(addMonths(t, -1)) }),
  ],
  ['this_month', [/\bthis month\b/, /इस महीने/], (t) => ({ from: startOfMonth(t), to: t })],
  ['last_7_days', [/\b(last|past) 7 days\b/], (t) => ({ from: addDays(t, -6), to: t })],
  ['last_30_days', [/\b(last|past) 30 days\b/], (t) => ({ from: addDays(t, -29), to: t })],
  [
    'this_year',
    [/\bthis (fiscal )?year\b/, /इस साल/],
    (t) => ({ from: fiscalYearStart(t), to: t }),
  ],
];

/** Checked in order: "what sold best" is a ranking, not a sales total. */
const INTENT_RULES: readonly (readonly [QuestionIntent, readonly RegExp[]])[] = [
  [
    'top_products',
    [
      /\b(best|top|most)( \d{1,2})?[- ]?(selling|sellers?|sold|products?|items?)\b/,
      /\bsold (the )?(best|most)\b/,
      /\bsells? (the )?(best|most)\b/,
      /सबसे (ज्यादा|ज़्यादा) बिक/,
    ],
  ],
  ['top_customers', [/\b(best|top|biggest)\b.*\bcustomers?\b/, /(सबसे अच्छे|बड़े) ग्राहक/]],
  [
    'low_stock',
    [/\b(low|out of) stock\b/, /\brunning (low|out)\b/, /\bstock[- ]?outs?\b/, /स्टॉक/],
  ],
  ['receivables', [/\b(owes?|owed|outstanding|receivables?|dues?|unpaid)\b/, /बकाया/]],
  ['collections_total', [/\b(collect(ed|ions?)?|received|payments?)\b/, /वसूली/]],
  ['sales_total', [/\b(sales|sell|sold|revenue|turnover)\b/, /बिक्री/]],
];

function matches(text: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/** Parses a question about the business into an intent, a date range and a row limit. */
export function parseQuestion(question: string, today: LocalDate): ParsedQuestion {
  const text = question.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_LENGTH);
  const intent = INTENT_RULES.find(([, patterns]) => matches(text, patterns))?.[0] ?? 'unknown';
  const rangeRule = RANGE_RULES.find(([, patterns]) => matches(text, patterns));
  const [rangeLabel, range] =
    rangeRule === undefined
      ? (['last_30_days', { from: addDays(today, -29), to: today }] as const)
      : ([rangeRule[0], rangeRule[2](today)] as const);
  const top = /\btop (\d{1,2})\b/.exec(text);
  const requested = top?.[1] === undefined ? DEFAULT_ANSWER_LIMIT : Number(top[1]);
  return {
    intent,
    rangeLabel,
    range,
    limit: Math.min(Math.max(requested, 1), MAX_ANSWER_LIMIT),
  };
}
