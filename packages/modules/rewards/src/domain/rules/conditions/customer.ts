import { daysBetween, localDate, parseIsoDate } from '../../time';
import { p } from '../params';
import { type ConditionOutcome, type ConditionStrategy } from '../registry';
import {
  MONEY_RANGE,
  describeRange,
  formatMinor,
  inRange,
  intRange,
  rangeParams,
  refineRange,
} from '../support';
import { REFERRAL_ROLES, describe, type CustomerRuleFacts, type Facts } from '../types';

function unknownCustomer(type: string): ConditionOutcome {
  return {
    passed: false,
    reason: describe(`condition.${type}.no_customer`, 'The customer is not known for this purchase'),
  };
}

function withCustomer(
  type: string,
  facts: Facts,
  check: (customer: CustomerRuleFacts) => ConditionOutcome,
): ConditionOutcome {
  return facts.customer === null ? unknownCustomer(type) : check(facts.customer);
}

/** Member of at least one of the customer segments (current membership, from the customers module). */
export const customerSegmentCondition: ConditionStrategy = {
  params: { segmentIds: p.uuids(1, 50) },
  evaluate: (params, facts) =>
    withCustomer('customer_segment', facts, (c) => {
      const passed = params.texts('segmentIds').some((id) => c.segmentIds.includes(id));
      return {
        passed,
        reason: describe(
          passed ? 'condition.customer_segment.passed' : 'condition.customer_segment.failed',
          passed ? 'The customer is in an eligible segment' : 'The customer is in none of the segments',
          { segmentIds: params.texts('segmentIds') },
        ),
      };
    }),
  describe: (params) =>
    describe('condition.customer_segment', 'Customers in the selected segments', {
      segmentIds: params.texts('segmentIds'),
    }),
};

/** The visit number of this purchase (previous visits + 1); `every: 5` matches visits 5, 10, 15... */
export const visitCountCondition: ConditionStrategy = {
  params: { ...intRange(1, 100_000), every: p.int(2, 1000, true) },
  refine: (params) => {
    const hasBound = ['gte', 'gt', 'lte', 'lt'].some((k) => params.has(k));
    if (!hasBound && !params.has('every')) return ['needs a bound or every'];
    return hasBound ? refineRange(params, 'int') : [];
  },
  evaluate: (params, facts) =>
    withCustomer('visit_count', facts, (c) => {
      const visit = c.priorVisitCount + 1;
      const every = params.int('every');
      const hasBound = ['gte', 'gt', 'lte', 'lt'].some((k) => params.has(k));
      const passed =
        (every === null || visit % every === 0) &&
        (!hasBound || inRange(BigInt(visit), params, 'int'));
      return {
        passed,
        reason: describe(
          passed ? 'condition.visit_count.passed' : 'condition.visit_count.failed',
          `This is visit ${visit}`,
          { visit, every, ...rangeParams(params) },
        ),
      };
    }),
  describe: (params) => {
    const every = params.int('every');
    const range = ['gte', 'gt', 'lte', 'lt'].some((k) => params.has(k))
      ? describeRange(params, 'int')
      : '';
    return describe(
      'condition.visit_count',
      every !== null ? `Every ${every}th visit${range ? `, visit ${range}` : ''}` : `Visit ${range}`,
      { every, ...rangeParams(params) },
    );
  },
};

/** Lifetime spend including this purchase. */
export const lifetimeSpendCondition: ConditionStrategy = {
  params: MONEY_RANGE,
  refine: (params) => refineRange(params, 'money'),
  evaluate: (params, facts, context) =>
    withCustomer('lifetime_spend', facts, (c) => {
      if (c.priorSpend.currency.code !== facts.purchase.total.currency.code) {
        return { passed: false, reason: describe('condition.currency_mismatch', 'Currency differs') };
      }
      const lifetime = c.priorSpend.add(facts.purchase.total);
      const passed = inRange(lifetime.amount, params, 'money');
      return {
        passed,
        reason: describe(
          passed ? 'condition.lifetime_spend.passed' : 'condition.lifetime_spend.failed',
          `Lifetime spend ${formatMinor(lifetime.amount, context.currency)} ${passed ? 'is' : 'is not'} ${describeRange(params, 'money', context.currency)}`,
          { lifetime: lifetime.amount.toString(), ...rangeParams(params) },
        ),
      };
    }),
  describe: (params) =>
    describe(
      'condition.lifetime_spend',
      `Lifetime spend ${describeRange(params, 'money')}`,
      rangeParams(params),
    ),
};

/** No purchase before this one (`value: false` targets returning customers instead). */
export const firstPurchaseCondition: ConditionStrategy = {
  params: { value: p.bool(true) },
  evaluate: (params, facts) =>
    withCustomer('first_purchase', facts, (c) => {
      const first = c.priorVisitCount === 0;
      const passed = first === (params.bool('value') ?? true);
      return {
        passed,
        reason: describe(
          passed ? 'condition.first_purchase.passed' : 'condition.first_purchase.failed',
          first ? 'This is the first purchase' : `The customer bought ${c.priorVisitCount} times before`,
          { priorVisits: c.priorVisitCount },
        ),
      };
    }),
  describe: (params) =>
    describe(
      'condition.first_purchase',
      (params.bool('value') ?? true) ? 'First purchase' : 'Returning customers',
      { value: params.bool('value') ?? true },
    ),
};

/** Days since the previous purchase (win-back). New customers pass only with `includeNewCustomers`. */
export const daysSinceLastPurchaseCondition: ConditionStrategy = {
  params: { ...intRange(0, 3650), includeNewCustomers: p.bool(true) },
  refine: (params) => refineRange(params, 'int'),
  evaluate: (params, facts, context) =>
    withCustomer('days_since_last_purchase', facts, (c) => {
      if (c.lastPurchaseAt === null) {
        const passed = params.bool('includeNewCustomers') ?? false;
        return {
          passed,
          reason: describe(
            'condition.days_since_last_purchase.new_customer',
            'The customer never bought before',
          ),
        };
      }
      const days = daysBetween(
        localDate(c.lastPurchaseAt, context.timezone),
        localDate(facts.purchase.occurredAt, context.timezone),
      );
      const passed = inRange(BigInt(days), params, 'int');
      return {
        passed,
        reason: describe(
          passed
            ? 'condition.days_since_last_purchase.passed'
            : 'condition.days_since_last_purchase.failed',
          `${days} days since the previous purchase`,
          { days, ...rangeParams(params) },
        ),
      };
    }),
  describe: (params) =>
    describe(
      'condition.days_since_last_purchase',
      `Last purchase ${describeRange(params, 'int')} days ago`,
      rangeParams(params),
    ),
};

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** The birthday's date in `year`; 29 February falls on the 28th in other years. */
function birthdayIn(year: number, month: number, day: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function daysFromBirthday(birthday: string, today: string): number | null {
  const b = parseIsoDate(birthday);
  const t = parseIsoDate(today);
  if (!b || !t) return null;
  let best: number | null = null;
  for (const year of [t[0] - 1, t[0], t[0] + 1]) {
    const diff = Math.abs(daysBetween(today, birthdayIn(year, b[1], b[2])));
    if (best === null || diff < best) best = diff;
  }
  return best;
}

/** The purchase falls within `withinDays` of the customer's birthday (0 = the day itself). */
export const birthdayCondition: ConditionStrategy = {
  params: { withinDays: p.int(0, 31, true) },
  evaluate: (params, facts, context) =>
    withCustomer('birthday', facts, (c) => {
      if (c.birthday === null) {
        return {
          passed: false,
          reason: describe('condition.birthday.unknown', 'The customer has no birthday on file'),
        };
      }
      const today = localDate(facts.purchase.occurredAt, context.timezone);
      const distance = daysFromBirthday(c.birthday, today);
      const within = params.int('withinDays') ?? 0;
      const passed = distance !== null && distance <= within;
      return {
        passed,
        reason: describe(
          passed ? 'condition.birthday.passed' : 'condition.birthday.failed',
          passed ? 'Within the birthday window' : 'Outside the birthday window',
          { distance, withinDays: within },
        ),
      };
    }),
  describe: (params) =>
    describe(
      'condition.birthday',
      (params.int('withinDays') ?? 0) === 0
        ? 'On the customer’s birthday'
        : `Within ${params.int('withinDays') ?? 0} days of the customer’s birthday`,
      { withinDays: params.int('withinDays') ?? 0 },
    ),
};

/** The evaluation comes from a completed referral, for the referrer or the referred friend. */
export const referralCondition: ConditionStrategy = {
  params: { role: p.enumOf([...REFERRAL_ROLES, 'any'], true) },
  evaluate(params, facts) {
    const role = params.text('role') ?? 'any';
    const passed =
      facts.source.kind === 'referral' && (role === 'any' || facts.source.referralRole === role);
    return {
      passed,
      reason: describe(
        passed ? 'condition.referral.passed' : 'condition.referral.failed',
        passed ? 'Earned through a referral' : 'Not a referral reward',
        { role, actual: facts.source.referralRole },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.referral',
      params.text('role') === 'referrer'
        ? 'For the customer who referred a friend'
        : params.text('role') === 'referred'
          ? 'For the referred friend'
          : 'For referrals',
      { role: params.text('role') ?? 'any' },
    ),
};
