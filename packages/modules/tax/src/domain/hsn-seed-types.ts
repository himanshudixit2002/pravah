/**
 * Seed vocabulary shared by the goods and services master files. Rates are indicative: they follow the
 * GST Council's rate rationalisation effective 22 September 2025 ("GST 2.0": 5% and 18% slabs plus a 40%
 * de-merit rate) with the earlier 2017 rates kept as history so effective-dated lookups can be exercised.
 * Businesses verify slabs against the current notifications before filing; the schedule is data and
 * platform admins correct it without a deploy.
 */
export interface PriorRate {
  /** Inclusive ISO dates (YYYY-MM-DD). */
  readonly from: string;
  readonly to: string;
  readonly rateBp: number;
  readonly cessBp?: number;
}

export interface HsnSeed {
  readonly code: string;
  readonly description: string;
  /** The rate in force today, in basis points. */
  readonly rateBp: number;
  readonly cessBp?: number;
  /** Earlier rates, oldest first; the current rate starts the day after the last one ends. */
  readonly prior?: readonly PriorRate[];
}

/** GST went live on 1 July 2017. */
export const GST_START_DATE = '2017-07-01';
/** The last day of the pre-rationalisation slabs. */
export const GST_1_LAST_DATE = '2025-09-21';
/** First day of the rationalised slabs. */
export const GST_2_START_DATE = '2025-09-22';

/** A 2017 rate that lasted until the 2025 rationalisation. */
export function since2017(rateBp: number, cessBp?: number): PriorRate {
  return cessBp === undefined
    ? { from: GST_START_DATE, to: GST_1_LAST_DATE, rateBp }
    : { from: GST_START_DATE, to: GST_1_LAST_DATE, rateBp, cessBp };
}

export function seed(
  code: string,
  description: string,
  rateBp: number,
  options: { cessBp?: number; prior?: readonly PriorRate[] } = {},
): HsnSeed {
  return {
    code,
    description,
    rateBp,
    ...(options.cessBp === undefined ? {} : { cessBp: options.cessBp }),
    ...(options.prior === undefined ? {} : { prior: options.prior }),
  };
}
