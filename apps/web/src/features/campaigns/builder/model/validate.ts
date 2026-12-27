import {
  MAX_RULE_MONEY_MINOR,
  RANGE_BOUNDS,
  RULE_ID_PATTERN,
  findAction,
  findCondition,
  rangeKindOf,
  type BuilderCatalog,
  type ParamDefinition,
  type ParamSpec,
} from './catalog';
import {
  depthOf,
  isGroup,
  leafCount,
  type ConditionNode,
  type RuleBlock,
  type RulesModel,
} from './tree';

/**
 * The builder's own checks, run on every edit so problems show next to the node at once. They mirror
 * the rewards rule validator for the parameter specs, the DSL limits and the refinements of the
 * built-in strategies; the server's `ValidateRules` stays the authority (its issues are merged in by
 * `issues.ts`), which also covers strategies this build does not know.
 */
export const ISSUE_CODES = [
  'rules_too_many',
  'rule_name',
  'rule_priority',
  'rule_id',
  'rule_id_duplicate',
  'condition_missing',
  'actions_missing',
  'actions_too_many',
  'conditions_too_many',
  'too_deep',
  'group_empty',
  'group_too_large',
  'not_empty',
  'type_unknown',
  'param_unknown',
  'param_required',
  'param_money',
  'param_positive',
  'param_int',
  'param_quantity',
  'param_uuid',
  'param_uuids',
  'param_enum',
  'param_enums',
  'param_ints',
  'param_time',
  'param_date',
  'param_text',
  'param_bool',
  'range_missing',
  'range_two_lower',
  'range_two_upper',
  'range_empty',
  'one_of',
  'needs_items',
  'needs_value_or_gift',
  'times_equal',
  'dates_reversed',
  'needs_bound_or_every',
  'server',
] as const;
export type IssueCode = (typeof ISSUE_CODES)[number];

export type IssueValues = Readonly<Record<string, string | number>>;

export interface BuilderIssue {
  /** The rule block, condition or action the issue belongs to; null for the whole rule set. */
  readonly nodeId: string | null;
  /** The parameter (or rule field) concerned, when the issue is about one. */
  readonly param?: string | undefined;
  readonly code: IssueCode;
  readonly values?: IssueValues | undefined;
  readonly source: 'client' | 'server';
  /** The server's explanation (English, from the rewards domain) for `server` issues. */
  readonly detail?: string | undefined;
}

type Problem = { readonly code: IssueCode; readonly param?: string; readonly values?: IssueValues };

const MONEY_PATTERN = /^\d{1,12}$/;
const QUANTITY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isIntArray(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

function distinct(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function quantityIsPositive(value: string): boolean {
  return QUANTITY_PATTERN.test(value) && Number(value) > 0;
}

/** One parameter against its spec; `null` when valid. */
export function checkParamValue(definition: ParamDefinition, value: unknown): Problem | null {
  switch (definition.kind) {
    case 'money':
      return typeof value === 'string' &&
        MONEY_PATTERN.test(value) &&
        BigInt(value) <= MAX_RULE_MONEY_MINOR
        ? null
        : { code: 'param_money' };
    case 'int':
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= definition.min &&
        value <= definition.max
        ? null
        : { code: 'param_int', values: { min: definition.min, max: definition.max } };
    case 'quantity':
      return typeof value === 'string' && quantityIsPositive(value)
        ? null
        : { code: 'param_quantity' };
    case 'uuid':
      return typeof value === 'string' && UUID_PATTERN.test(value) ? null : { code: 'param_uuid' };
    case 'uuids':
      return isStringArray(value) &&
        value.length >= definition.min &&
        value.length <= definition.max &&
        value.every((item) => UUID_PATTERN.test(item)) &&
        distinct(value)
        ? null
        : { code: 'param_uuids', values: { min: definition.min, max: definition.max } };
    case 'enum':
      return typeof value === 'string' && definition.values.includes(value)
        ? null
        : { code: 'param_enum' };
    case 'enums':
      return isStringArray(value) &&
        value.length >= definition.min &&
        value.length <= definition.max &&
        value.every((item) => definition.values.includes(item)) &&
        distinct(value)
        ? null
        : { code: 'param_enums', values: { min: definition.min, max: definition.max } };
    case 'ints':
      return isIntArray(value) &&
        value.length >= definition.minItems &&
        value.length <= definition.maxItems &&
        value.every((item) => item >= definition.min && item <= definition.max) &&
        distinct(value)
        ? null
        : { code: 'param_ints', values: { min: definition.minItems, max: definition.maxItems } };
    case 'time':
      return typeof value === 'string' && TIME_PATTERN.test(value) ? null : { code: 'param_time' };
    case 'date':
      return typeof value === 'string' && isValidDate(value) ? null : { code: 'param_date' };
    case 'text':
      return typeof value === 'string' &&
        value.length >= definition.minLength &&
        value.length <= definition.maxLength &&
        (definition.pattern === null || new RegExp(definition.pattern).test(value))
        ? null
        : {
            code: 'param_text',
            values: { min: definition.minLength, max: definition.maxLength },
          };
    case 'bool':
      return typeof value === 'boolean' ? null : { code: 'param_bool' };
  }
}

/** Every parameter of a node against the spec: unknown keys, missing required ones, bad values. */
export function checkParams(
  spec: ParamSpec,
  params: Readonly<Record<string, unknown>>,
): readonly Problem[] {
  const problems: Problem[] = [];
  for (const name of Object.keys(params)) {
    if (!(name in spec)) problems.push({ code: 'param_unknown', param: name });
  }
  for (const [name, definition] of Object.entries(spec)) {
    const value = params[name];
    if (value === undefined) {
      if (!definition.optional) problems.push({ code: 'param_required', param: name });
      continue;
    }
    const problem = checkParamValue(definition, value);
    if (problem) problems.push({ ...problem, param: name });
  }
  return problems;
}

// --------------------------------------------------------------------------------- refinements

function boundValue(params: Readonly<Record<string, unknown>>, bound: string): bigint | null {
  const raw = params[bound];
  if (typeof raw === 'string' && MONEY_PATTERN.test(raw)) return BigInt(raw);
  if (typeof raw === 'number' && Number.isInteger(raw)) return BigInt(raw);
  return null;
}

/** The domain's `refineRange`: one bound at least, one lower and one upper at most, non-empty. */
export function checkRange(
  params: Readonly<Record<string, unknown>>,
  requireBound = true,
): readonly Problem[] {
  const gte = boundValue(params, 'gte');
  const gt = boundValue(params, 'gt');
  const lte = boundValue(params, 'lte');
  const lt = boundValue(params, 'lt');
  const problems: Problem[] = [];
  if (gte === null && gt === null && lte === null && lt === null) {
    return requireBound ? [{ code: 'range_missing' }] : [];
  }
  if (gte !== null && gt !== null) problems.push({ code: 'range_two_lower' });
  if (lte !== null && lt !== null) problems.push({ code: 'range_two_upper' });
  const lower = gte ?? gt;
  const upper = lte ?? lt;
  if (lower !== null && upper !== null) {
    const empty = gte !== null && lte !== null ? lower > upper : lower >= upper;
    if (empty) problems.push({ code: 'range_empty' });
  }
  return problems;
}

function has(params: Readonly<Record<string, unknown>>, name: string): boolean {
  return params[name] !== undefined;
}

function positiveMoney(params: Readonly<Record<string, unknown>>, name: string): boolean {
  const raw = params[name];
  return typeof raw === 'string' && MONEY_PATTERN.test(raw) && BigInt(raw) > 0n;
}

function exactlyOne(
  params: Readonly<Record<string, unknown>>,
  a: string,
  b: string,
): readonly Problem[] {
  return has(params, a) === has(params, b) ? [{ code: 'one_of', values: { a, b } }] : [];
}

function positiveIfSet(params: Readonly<Record<string, unknown>>, name: string): readonly Problem[] {
  return has(params, name) && !positiveMoney(params, name)
    ? [{ code: 'param_positive', param: name }]
    : [];
}

type Refinement = (params: Readonly<Record<string, unknown>>) => readonly Problem[];

/** Cross-field rules of the built-in strategies (each strategy's `refine` in the rewards domain). */
const REFINEMENTS: Readonly<Record<string, Refinement>> = {
  items_purchased: (params) =>
    isStringArray(params.productIds) || isStringArray(params.categoryIds)
      ? []
      : [{ code: 'needs_items' }],
  visit_count: (params) => {
    const bounded = RANGE_BOUNDS.some((bound) => has(params, bound));
    if (!bounded && !has(params, 'every')) return [{ code: 'needs_bound_or_every' }];
    return bounded ? checkRange(params) : [];
  },
  time_of_day: (params) =>
    typeof params.from === 'string' && params.from === params.to ? [{ code: 'times_equal' }] : [],
  date_range: (params) =>
    typeof params.from === 'string' && typeof params.to === 'string' && params.from > params.to
      ? [{ code: 'dates_reversed' }]
      : [],
  flat_discount: (params) =>
    positiveMoney(params, 'amount') ? [] : [{ code: 'param_positive', param: 'amount' }],
  issue_voucher: (params) => {
    if (!has(params, 'value') && !has(params, 'giftId')) return [{ code: 'needs_value_or_gift' }];
    return positiveIfSet(params, 'value');
  },
  draw_entries: (params) => [
    ...exactlyOne(params, 'entries', 'perAmount'),
    ...positiveIfSet(params, 'perAmount'),
  ],
  grant_points: (params) => [
    ...exactlyOne(params, 'points', 'perAmount'),
    ...positiveIfSet(params, 'perAmount'),
  ],
};

/** Refinements for a node: its strategy's own, else the generic range rule for range specs. */
function refine(
  type: string,
  spec: ParamSpec,
  params: Readonly<Record<string, unknown>>,
): readonly Problem[] {
  const own = REFINEMENTS[type];
  if (own) return own(params);
  return rangeKindOf(spec) !== null ? checkRange(params) : [];
}

/** Parameter problems first; refinements only once every parameter is well formed (as the domain). */
export function checkNode(
  type: string,
  spec: ParamSpec,
  params: Readonly<Record<string, unknown>>,
): readonly Problem[] {
  const problems = checkParams(spec, params);
  return problems.length > 0 ? problems : refine(type, spec, params);
}

// ------------------------------------------------------------------------------------- model

class Collector {
  readonly issues: BuilderIssue[] = [];

  add(nodeId: string | null, problem: Problem): void {
    this.issues.push({
      nodeId,
      code: problem.code,
      ...(problem.param === undefined ? {} : { param: problem.param }),
      ...(problem.values === undefined ? {} : { values: problem.values }),
      source: 'client',
    });
  }
}

function checkCondition(
  node: ConditionNode,
  catalog: BuilderCatalog,
  out: Collector,
): void {
  if (isGroup(node)) {
    if (node.children.length === 0) out.add(node.id, { code: 'group_empty' });
    if (node.children.length > catalog.limits.maxGroupSize) {
      out.add(node.id, { code: 'group_too_large', values: { max: catalog.limits.maxGroupSize } });
    }
    node.children.forEach((child) => checkCondition(child, catalog, out));
    return;
  }
  if (node.kind === 'not') {
    if (node.child === null) out.add(node.id, { code: 'not_empty' });
    else checkCondition(node.child, catalog, out);
    return;
  }
  const entry = findCondition(catalog, node.type);
  if (!entry) {
    out.add(node.id, { code: 'type_unknown', values: { type: node.type } });
    return;
  }
  checkNode(node.type, entry.params, node.params).forEach((problem) => out.add(node.id, problem));
}

function checkRule(rule: RuleBlock, catalog: BuilderCatalog, out: Collector): void {
  const { limits } = catalog;
  const name = rule.name.trim();
  if (name.length === 0 || rule.name.length > limits.maxNameLength) {
    out.add(rule.id, { code: 'rule_name', param: 'name', values: { max: limits.maxNameLength } });
  }
  if (
    !Number.isInteger(rule.priority) ||
    rule.priority < limits.minPriority ||
    rule.priority > limits.maxPriority
  ) {
    out.add(rule.id, {
      code: 'rule_priority',
      param: 'priority',
      values: { min: limits.minPriority, max: limits.maxPriority },
    });
  }
  if (!RULE_ID_PATTERN.test(rule.ruleId)) out.add(rule.id, { code: 'rule_id', param: 'id' });
  if (rule.when === null) {
    out.add(rule.id, { code: 'condition_missing' });
  } else {
    if (depthOf(rule.when) > limits.maxDepth) {
      out.add(rule.id, { code: 'too_deep', values: { max: limits.maxDepth } });
    }
    if (leafCount(rule.when) > limits.maxLeavesPerRule) {
      out.add(rule.id, { code: 'conditions_too_many', values: { max: limits.maxLeavesPerRule } });
    }
    checkCondition(rule.when, catalog, out);
  }
  if (rule.then.length === 0) out.add(rule.id, { code: 'actions_missing' });
  if (rule.then.length > limits.maxActionsPerRule) {
    out.add(rule.id, { code: 'actions_too_many', values: { max: limits.maxActionsPerRule } });
  }
  for (const action of rule.then) {
    const entry = findAction(catalog, action.type);
    if (!entry) {
      out.add(action.id, { code: 'type_unknown', values: { type: action.type } });
      continue;
    }
    checkNode(action.type, entry.params, action.params).forEach((problem) =>
      out.add(action.id, problem),
    );
  }
}

/** Every problem of the model, in canvas order. An empty rule set is a valid draft. */
export function validateModel(model: RulesModel, catalog: BuilderCatalog): readonly BuilderIssue[] {
  const out = new Collector();
  if (model.rules.length > catalog.limits.maxRules) {
    out.add(null, { code: 'rules_too_many', values: { max: catalog.limits.maxRules } });
  }
  const seen = new Set<string>();
  for (const rule of model.rules) {
    if (seen.has(rule.ruleId)) out.add(rule.id, { code: 'rule_id_duplicate', param: 'id' });
    seen.add(rule.ruleId);
    checkRule(rule, catalog, out);
  }
  return out.issues;
}

/** Issues of one node (and, for a rule block, of the rule's own fields only). */
export function issuesFor(issues: readonly BuilderIssue[], nodeId: string): readonly BuilderIssue[] {
  return issues.filter((issue) => issue.nodeId === nodeId);
}
