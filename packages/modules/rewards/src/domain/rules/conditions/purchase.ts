import { p } from '../params';
import { type ConditionStrategy } from '../registry';
import {
  ITEM_FILTER,
  MONEY_RANGE,
  describeRange,
  formatMinor,
  formatQuantity,
  inRange,
  matchingLines,
  rangeParams,
  refineRange,
  sumLines,
  sumQuantity,
} from '../support';
import { describe } from '../types';

/** Grand total of the purchase (the campaign's eligible lines when it restricts products). */
export const invoiceTotalCondition: ConditionStrategy = {
  params: MONEY_RANGE,
  refine: (params) => refineRange(params, 'money'),
  evaluate(params, facts, context) {
    const total = facts.purchase.total;
    if (total.currency.code !== context.currency) {
      return { passed: false, reason: describe('condition.currency_mismatch', 'Currency differs') };
    }
    const passed = inRange(total.amount, params, 'money');
    const shown = formatMinor(total.amount, context.currency);
    return {
      passed,
      reason: describe(
        passed ? 'condition.invoice_total.passed' : 'condition.invoice_total.failed',
        `Bill total ${shown} ${passed ? 'is' : 'is not'} ${describeRange(params, 'money', context.currency)}`,
        { total: total.amount.toString(), ...rangeParams(params) },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.invoice_total',
      `Bill total ${describeRange(params, 'money')}`,
      rangeParams(params),
    ),
};

/**
 * Items or categories bought. `any`: the matching lines together reach `minQuantity`; `all`: every listed
 * product and every listed category reaches it on its own.
 */
export const itemsPurchasedCondition: ConditionStrategy = {
  params: {
    ...ITEM_FILTER,
    minQuantity: p.quantity(true),
    match: p.enumOf(['any', 'all'], true),
  },
  refine: (params) =>
    params.texts('productIds').length + params.texts('categoryIds').length === 0
      ? ['needs productIds or categoryIds']
      : [],
  evaluate(params, facts) {
    const min = params.quantity('minQuantity') ?? 1000n;
    const lines = facts.purchase.lines;
    let passed: boolean;
    if ((params.text('match') ?? 'any') === 'all') {
      const products = params.texts('productIds');
      const categories = params.texts('categoryIds');
      passed =
        products.every((id) => sumQuantity(lines.filter((l) => l.productId === id)) >= min) &&
        categories.every((id) => sumQuantity(lines.filter((l) => l.categoryId === id)) >= min);
    } else {
      passed = sumQuantity(matchingLines(lines, params)) >= min;
    }
    return {
      passed,
      reason: describe(
        passed ? 'condition.items_purchased.passed' : 'condition.items_purchased.failed',
        passed
          ? 'The required items are on the bill'
          : `The bill lacks the required items (at least ${formatQuantity(min)})`,
        { minQuantity: formatQuantity(min) },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.items_purchased',
      `Buy at least ${formatQuantity(params.quantity('minQuantity') ?? 1000n)} of the selected items`,
      {
        productIds: params.texts('productIds'),
        categoryIds: params.texts('categoryIds'),
        match: params.text('match') ?? 'any',
      },
    ),
};

/** Spend on matching items (all items when no filter). */
export const itemsTotalCondition: ConditionStrategy = {
  params: { ...ITEM_FILTER, ...MONEY_RANGE },
  refine: (params) => refineRange(params, 'money'),
  evaluate(params, facts, context) {
    const spend = sumLines(matchingLines(facts.purchase.lines, params), context.currency);
    const passed = inRange(spend.amount, params, 'money');
    return {
      passed,
      reason: describe(
        passed ? 'condition.items_total.passed' : 'condition.items_total.failed',
        `Spend on the selected items ${formatMinor(spend.amount, context.currency)} ${passed ? 'is' : 'is not'} ${describeRange(params, 'money', context.currency)}`,
        { spend: spend.amount.toString(), ...rangeParams(params) },
      ),
    };
  },
  describe: (params) =>
    describe(
      'condition.items_total',
      `Spend on the selected items ${describeRange(params, 'money')}`,
      rangeParams(params),
    ),
};

export const PAYMENT_METHODS = [
  'cash',
  'upi',
  'card',
  'netbanking',
  'wallet',
  'bank_transfer',
  'cheque',
  'credit',
  'other',
] as const;

/** Paid (at least partly) with one of the methods. */
export const paymentMethodCondition: ConditionStrategy = {
  params: { methods: p.enums(PAYMENT_METHODS, 1, PAYMENT_METHODS.length) },
  evaluate(params, facts) {
    const wanted = params.texts('methods');
    const passed = facts.purchase.paymentMethods.some((m) => wanted.includes(m));
    return {
      passed,
      reason: describe(
        passed ? 'condition.payment_method.passed' : 'condition.payment_method.failed',
        passed ? 'Paid with an eligible method' : `Not paid with ${wanted.join(' or ')}`,
        { methods: wanted, used: facts.purchase.paymentMethods },
      ),
    };
  },
  describe: (params) =>
    describe('condition.payment_method', `Pay with ${params.texts('methods').join(' or ')}`, {
      methods: params.texts('methods'),
    }),
};

/** Bought at one of the branches. */
export const branchCondition: ConditionStrategy = {
  params: { branchIds: p.uuids(1, 100) },
  evaluate(params, facts) {
    const branch = facts.purchase.branchId;
    const passed = branch !== null && params.texts('branchIds').includes(branch);
    return {
      passed,
      reason: describe(
        passed ? 'condition.branch.passed' : 'condition.branch.failed',
        passed ? 'Bought at an eligible branch' : 'Not bought at an eligible branch',
        { branchId: branch },
      ),
    };
  },
  describe: (params) =>
    describe('condition.branch', 'At the selected branches', {
      branchIds: params.texts('branchIds'),
    }),
};
