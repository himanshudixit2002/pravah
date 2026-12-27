import { localDate, localMinuteOfDay, localParts, parseTimeOfDay } from '../../time';
import { p } from '../params';
import { type ConditionStrategy } from '../registry';
import { describe } from '../types';

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** ISO weekday (1 = Monday) of the purchase in the campaign timezone. */
export const dayOfWeekCondition: ConditionStrategy = {
  params: { days: p.ints(1, 7, 1, 7) },
  evaluate(params, facts, context) {
    const weekday = localParts(facts.purchase.occurredAt, context.timezone).weekday;
    const passed = params.ints('days').includes(weekday);
    return {
      passed,
      reason: describe(
        passed ? 'condition.day_of_week.passed' : 'condition.day_of_week.failed',
        `${DAY_NAMES[weekday] ?? weekday} ${passed ? 'is' : 'is not'} an eligible day`,
        { weekday },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.day_of_week',
      `On ${params
        .ints('days')
        .map((d) => DAY_NAMES[d] ?? String(d))
        .join(', ')}`,
      { days: params.ints('days').map(String) },
    ),
};

/** Local time of day in `[from, to)`; `from > to` wraps past midnight (22:00-02:00). */
export const timeOfDayCondition: ConditionStrategy = {
  params: { from: p.time(), to: p.time() },
  refine: (params) =>
    params.text('from') === params.text('to') ? ['from and to must differ'] : [],
  evaluate(params, facts, context) {
    const from = parseTimeOfDay(params.text('from') ?? '') ?? 0;
    const to = parseTimeOfDay(params.text('to') ?? '') ?? 0;
    const minute = localMinuteOfDay(facts.purchase.occurredAt, context.timezone);
    const passed = from < to ? minute >= from && minute < to : minute >= from || minute < to;
    return {
      passed,
      reason: describe(
        passed ? 'condition.time_of_day.passed' : 'condition.time_of_day.failed',
        passed ? 'Within the eligible hours' : 'Outside the eligible hours',
        { from: params.text('from'), to: params.text('to') },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.time_of_day',
      `Between ${params.text('from') ?? ''} and ${params.text('to') ?? ''}`,
      { from: params.text('from'), to: params.text('to') },
    ),
};

/** Local date within `[from, to]` (inclusive), e.g. a festival week inside a longer campaign. */
export const dateRangeCondition: ConditionStrategy = {
  params: { from: p.date(), to: p.date() },
  refine: (params) =>
    (params.text('from') ?? '') > (params.text('to') ?? '') ? ['from must not be after to'] : [],
  evaluate(params, facts, context) {
    const day = localDate(facts.purchase.occurredAt, context.timezone);
    const passed = day >= (params.text('from') ?? '') && day <= (params.text('to') ?? '');
    return {
      passed,
      reason: describe(
        passed ? 'condition.date_range.passed' : 'condition.date_range.failed',
        `${day} ${passed ? 'is' : 'is not'} within the eligible dates`,
        { date: day, from: params.text('from'), to: params.text('to') },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.date_range',
      `From ${params.text('from') ?? ''} to ${params.text('to') ?? ''}`,
      { from: params.text('from'), to: params.text('to') },
    ),
};
