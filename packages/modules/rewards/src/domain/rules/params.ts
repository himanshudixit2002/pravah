import { Money, isUuid, parseDecimal } from '@pravah/kernel';
import { parseIsoDate, parseTimeOfDay } from '../time';

/**
 * Declarative parameter specs. Each strategy describes its parameters once; the domain validator
 * interprets the spec and the contracts layer derives the Zod schema of the builder UI from the same
 * spec, so the two can never drift (and a newly registered strategy gets both for free).
 */
export type ParamKind =
  | { readonly kind: 'money' }
  | { readonly kind: 'int'; readonly min: number; readonly max: number }
  | { readonly kind: 'quantity' }
  | { readonly kind: 'uuid' }
  | { readonly kind: 'uuids'; readonly min: number; readonly max: number }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | {
      readonly kind: 'enums';
      readonly values: readonly string[];
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly kind: 'ints';
      readonly min: number;
      readonly max: number;
      readonly minItems: number;
      readonly maxItems: number;
    }
  | { readonly kind: 'time' }
  | { readonly kind: 'date' }
  | {
      readonly kind: 'text';
      readonly pattern: string | null;
      readonly minLength: number;
      readonly maxLength: number;
    }
  | { readonly kind: 'bool' };

export type ParamDefinition = ParamKind & { readonly optional?: boolean };

export type ParamSpec = Readonly<Record<string, ParamDefinition>>;

/** Largest money amount a rule may name: ₹1,00,00,00,000 (10^11 paise). Keeps sums far from overflow. */
export const MAX_RULE_MONEY_MINOR = 100_000_000_000n;
/** Quantities have three decimals (kernel `Quantity`). */
export const QUANTITY_SCALE = 1000n;

const MONEY_PATTERN = /^\d{1,12}$/;

export const p = {
  money: (optional = false): ParamDefinition => ({ kind: 'money', optional }),
  int: (min: number, max: number, optional = false): ParamDefinition => ({
    kind: 'int',
    min,
    max,
    optional,
  }),
  quantity: (optional = false): ParamDefinition => ({ kind: 'quantity', optional }),
  uuid: (optional = false): ParamDefinition => ({ kind: 'uuid', optional }),
  uuids: (min: number, max: number, optional = false): ParamDefinition => ({
    kind: 'uuids',
    min,
    max,
    optional,
  }),
  enumOf: (values: readonly string[], optional = false): ParamDefinition => ({
    kind: 'enum',
    values,
    optional,
  }),
  enums: (values: readonly string[], min: number, max: number, optional = false): ParamDefinition => ({
    kind: 'enums',
    values,
    min,
    max,
    optional,
  }),
  ints: (
    min: number,
    max: number,
    minItems: number,
    maxItems: number,
    optional = false,
  ): ParamDefinition => ({ kind: 'ints', min, max, minItems, maxItems, optional }),
  time: (optional = false): ParamDefinition => ({ kind: 'time', optional }),
  date: (optional = false): ParamDefinition => ({ kind: 'date', optional }),
  text: (
    pattern: string | null,
    minLength: number,
    maxLength: number,
    optional = false,
  ): ParamDefinition => ({ kind: 'text', pattern, minLength, maxLength, optional }),
  bool: (optional = false): ParamDefinition => ({ kind: 'bool', optional }),
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isIntArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => Number.isInteger(v));
}

/** Parses a positive quantity with at most three decimals ("1", "0.5", "2.250") to scaled units. */
export function parseQuantityScaled(value: string): bigint | null {
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(value)) return null;
  const parsed = parseDecimal(value);
  if (!parsed) return null;
  const scaled = parsed.unscaled * 10n ** BigInt(3 - parsed.scale);
  return scaled > 0n ? scaled : null;
}

/** One problem with one parameter; `undefined` means valid. */
function checkParam(def: ParamDefinition, value: unknown): string | undefined {
  switch (def.kind) {
    case 'money':
      return typeof value === 'string' && MONEY_PATTERN.test(value) && BigInt(value) <= MAX_RULE_MONEY_MINOR
        ? undefined
        : 'must be minor units as a non-negative integer string';
    case 'int':
      return Number.isInteger(value) && (value as number) >= def.min && (value as number) <= def.max
        ? undefined
        : `must be an integer from ${def.min} to ${def.max}`;
    case 'quantity':
      return typeof value === 'string' && parseQuantityScaled(value) !== null
        ? undefined
        : 'must be a positive quantity with at most 3 decimals';
    case 'uuid':
      return isUuid(value) ? undefined : 'must be a UUID';
    case 'uuids':
      return isStringArray(value) &&
        value.length >= def.min &&
        value.length <= def.max &&
        value.every((v) => isUuid(v)) &&
        new Set(value).size === value.length
        ? undefined
        : `must be ${def.min}-${def.max} distinct UUIDs`;
    case 'enum':
      return typeof value === 'string' && def.values.includes(value)
        ? undefined
        : `must be one of ${def.values.join(', ')}`;
    case 'enums':
      return isStringArray(value) &&
        value.length >= def.min &&
        value.length <= def.max &&
        value.every((v) => def.values.includes(v)) &&
        new Set(value).size === value.length
        ? undefined
        : `must be ${def.min}-${def.max} distinct values of ${def.values.join(', ')}`;
    case 'ints':
      return isIntArray(value) &&
        value.length >= def.minItems &&
        value.length <= def.maxItems &&
        value.every((v) => v >= def.min && v <= def.max) &&
        new Set(value).size === value.length
        ? undefined
        : `must be ${def.minItems}-${def.maxItems} distinct integers from ${def.min} to ${def.max}`;
    case 'time':
      return typeof value === 'string' && parseTimeOfDay(value) !== null
        ? undefined
        : 'must be a time HH:MM';
    case 'date':
      return typeof value === 'string' && parseIsoDate(value) !== null
        ? undefined
        : 'must be a date YYYY-MM-DD';
    case 'text':
      return typeof value === 'string' &&
        value.length >= def.minLength &&
        value.length <= def.maxLength &&
        (def.pattern === null || new RegExp(def.pattern).test(value))
        ? undefined
        : `must be text of ${def.minLength}-${def.maxLength} characters${def.pattern ? ` matching ${def.pattern}` : ''}`;
    case 'bool':
      return typeof value === 'boolean' ? undefined : 'must be true or false';
  }
}

export interface ParamIssue {
  readonly param: string;
  readonly message: string;
}

/** Checks a node's parameters against a spec; unknown keys (other than `type`) are refused. */
export function validateParams(
  spec: ParamSpec,
  node: Readonly<Record<string, unknown>>,
): readonly ParamIssue[] {
  const issues: ParamIssue[] = [];
  for (const key of Object.keys(node)) {
    if (key !== 'type' && !(key in spec)) issues.push({ param: key, message: 'is not a parameter' });
  }
  for (const [name, def] of Object.entries(spec)) {
    const value = node[name];
    if (value === undefined) {
      if (!def.optional) issues.push({ param: name, message: 'is required' });
      continue;
    }
    const problem = checkParam(def, value);
    if (problem) issues.push({ param: name, message: problem });
  }
  return issues;
}

/**
 * Typed read access to validated parameters. Strategies only receive nodes that passed
 * `validateParams`, but every accessor still checks the runtime type and falls back to `null`.
 */
export class Params {
  constructor(private readonly node: Readonly<Record<string, unknown>>) {}

  has(name: string): boolean {
    return this.node[name] !== undefined;
  }

  money(name: string, currency: string): Money | null {
    const v = this.node[name];
    return typeof v === 'string' && MONEY_PATTERN.test(v) ? Money.of(BigInt(v), currency) : null;
  }

  int(name: string): number | null {
    const v = this.node[name];
    return Number.isInteger(v) ? (v as number) : null;
  }

  quantity(name: string): bigint | null {
    const v = this.node[name];
    return typeof v === 'string' ? parseQuantityScaled(v) : null;
  }

  text(name: string): string | null {
    const v = this.node[name];
    return typeof v === 'string' ? v : null;
  }

  texts(name: string): readonly string[] {
    const v = this.node[name];
    return isStringArray(v) ? v : [];
  }

  ints(name: string): readonly number[] {
    const v = this.node[name];
    return isIntArray(v) ? v : [];
  }

  bool(name: string): boolean | null {
    const v = this.node[name];
    return typeof v === 'boolean' ? v : null;
  }

  /** The raw validated node, for traces. */
  raw(): Readonly<Record<string, unknown>> {
    return this.node;
  }
}
