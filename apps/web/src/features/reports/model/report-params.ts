/**
 * The report center's parameter form, generated from each report's parameter schema. Reports
 * publish their Zod schema as JSON Schema (`z.toJSONSchema`, input side), so this reads the subset
 * Zod emits for report parameters: dates, months, enums, booleans, integers, numbers, UUIDs (a
 * branch picker for `branchId`) and free text. Anything else is shown as text and validated by
 * the server, which parses the parameters with the real schema again.
 */
export type ParamField =
  | {
      readonly kind: 'date';
      readonly name: string;
      readonly required: boolean;
      readonly defaultValue: string | null;
    }
  | {
      readonly kind: 'month';
      readonly name: string;
      readonly required: boolean;
      readonly defaultValue: string | null;
    }
  | {
      readonly kind: 'enum';
      readonly name: string;
      readonly required: boolean;
      readonly options: readonly string[];
      readonly defaultValue: string | null;
    }
  | {
      readonly kind: 'boolean';
      readonly name: string;
      readonly required: false;
      readonly defaultValue: boolean;
    }
  | {
      readonly kind: 'integer' | 'number';
      readonly name: string;
      readonly required: boolean;
      readonly min: number | null;
      readonly max: number | null;
      readonly defaultValue: number | null;
    }
  | {
      readonly kind: 'branch';
      readonly name: string;
      readonly required: boolean;
      readonly defaultValue: null;
    }
  | {
      readonly kind: 'uuid';
      readonly name: string;
      readonly required: boolean;
      readonly defaultValue: null;
    }
  | {
      readonly kind: 'text';
      readonly name: string;
      readonly required: boolean;
      readonly defaultValue: string | null;
    };

type JsonObject = Readonly<Record<string, unknown>>;

const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';
const MONTH_PATTERN = '^\\d{4}-(0[1-9]|1[0-2])$';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `anyOf: [X, {type: 'null'}]` (a nullish field) is X, optional. */
function unwrapNullable(schema: JsonObject): { schema: JsonObject; nullable: boolean } {
  const anyOf = schema.anyOf;
  if (Array.isArray(anyOf)) {
    const nonNull = anyOf.filter((part) => !(isObject(part) && part.type === 'null'));
    const [only] = nonNull;
    if (nonNull.length === 1 && isObject(only)) return { schema: only, nullable: true };
  }
  return { schema, nullable: false };
}

function fieldFor(name: string, raw: JsonObject, required: boolean): ParamField {
  const { schema, nullable } = unwrapNullable(raw);
  const isRequired = required && !nullable;
  const def = raw.default ?? schema.default;
  if (Array.isArray(schema.enum) && schema.enum.every((value) => typeof value === 'string')) {
    return {
      kind: 'enum',
      name,
      required: isRequired,
      options: schema.enum,
      defaultValue: typeof def === 'string' ? def : null,
    };
  }
  switch (schema.type) {
    case 'boolean':
      return { kind: 'boolean', name, required: false, defaultValue: def === true };
    case 'integer':
    case 'number':
      return {
        kind: schema.type,
        name,
        required: isRequired,
        min: typeof schema.minimum === 'number' ? schema.minimum : null,
        max: typeof schema.maximum === 'number' ? schema.maximum : null,
        defaultValue: typeof def === 'number' ? def : null,
      };
    case 'string': {
      if (schema.format === 'date' || schema.pattern === DATE_PATTERN) {
        return {
          kind: 'date',
          name,
          required: isRequired,
          defaultValue: typeof def === 'string' ? def : null,
        };
      }
      if (schema.pattern === MONTH_PATTERN) {
        return {
          kind: 'month',
          name,
          required: isRequired,
          defaultValue: typeof def === 'string' ? def : null,
        };
      }
      if (schema.format === 'uuid') {
        return name === 'branchId'
          ? { kind: 'branch', name, required: isRequired, defaultValue: null }
          : { kind: 'uuid', name, required: isRequired, defaultValue: null };
      }
      return {
        kind: 'text',
        name,
        required: isRequired,
        defaultValue: typeof def === 'string' ? def : null,
      };
    }
    default:
      return { kind: 'text', name, required: isRequired, defaultValue: null };
  }
}

/** The form fields of a report, in the schema's property order. */
export function fieldsFromJsonSchema(schema: unknown): ParamField[] {
  if (!isObject(schema) || !isObject(schema.properties)) return [];
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.filter((key) => typeof key === 'string') : [],
  );
  return Object.entries(schema.properties)
    .filter((entry): entry is [string, JsonObject] => isObject(entry[1]))
    .map(([name, property]) => fieldFor(name, property, required.has(name)));
}

/** Form values are strings (what inputs hold); booleans are `'true'`/`'false'`. */
export type ParamValues = Readonly<Record<string, string>>;

export interface ParamDefaults {
  /** Fills `from`/`to` (and `asOf`) when the report has no default of its own. */
  readonly from: string;
  readonly to: string;
  readonly month: string;
}

/** Initial values: the URL first, then the schema's default, then sensible dates. */
export function initialParamValues(
  fields: readonly ParamField[],
  url: Readonly<Record<string, string | undefined>>,
  defaults: ParamDefaults,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    const fromUrl = url[field.name];
    if (fromUrl !== undefined) {
      values[field.name] = fromUrl;
      continue;
    }
    switch (field.kind) {
      case 'boolean':
        values[field.name] = String(field.defaultValue);
        break;
      case 'integer':
      case 'number':
        values[field.name] = field.defaultValue === null ? '' : String(field.defaultValue);
        break;
      case 'date':
        values[field.name] =
          field.defaultValue ??
          (field.name === 'from'
            ? defaults.from
            : field.required || field.name === 'to'
              ? defaults.to
              : '');
        break;
      case 'month':
        values[field.name] = field.defaultValue ?? (field.required ? defaults.month : '');
        break;
      case 'enum':
        values[field.name] = field.defaultValue ?? (field.required ? (field.options[0] ?? '') : '');
        break;
      default:
        values[field.name] = field.defaultValue ?? '';
    }
  }
  return values;
}

export const PARAM_PROBLEMS = {
  required: 'FIELD_REQUIRED',
  invalid: 'FIELD_INVALID',
  tooSmall: 'FIELD_TOO_SMALL',
  tooLarge: 'FIELD_TOO_LARGE',
  range: 'RANGE_REVERSED',
} as const;
export type ParamProblem = (typeof PARAM_PROBLEMS)[keyof typeof PARAM_PROBLEMS];

/** Problems per field name (message keys); empty when the values can be sent. */
export function paramProblems(
  fields: readonly ParamField[],
  values: ParamValues,
): Record<string, ParamProblem> {
  const problems: Record<string, ParamProblem> = {};
  for (const field of fields) {
    const value = (values[field.name] ?? '').trim();
    if (value === '') {
      if (field.required) problems[field.name] = PARAM_PROBLEMS.required;
      continue;
    }
    switch (field.kind) {
      case 'date':
        if (!ISO_DATE.test(value)) problems[field.name] = PARAM_PROBLEMS.invalid;
        break;
      case 'month':
        if (!MONTH.test(value)) problems[field.name] = PARAM_PROBLEMS.invalid;
        break;
      case 'enum':
        if (!field.options.includes(value)) problems[field.name] = PARAM_PROBLEMS.invalid;
        break;
      case 'branch':
      case 'uuid':
        if (!UUID.test(value)) problems[field.name] = PARAM_PROBLEMS.invalid;
        break;
      case 'integer':
      case 'number': {
        const number = Number(value);
        if (!Number.isFinite(number) || (field.kind === 'integer' && !Number.isInteger(number))) {
          problems[field.name] = PARAM_PROBLEMS.invalid;
        } else if (field.min !== null && number < field.min) {
          problems[field.name] = PARAM_PROBLEMS.tooSmall;
        } else if (field.max !== null && number > field.max) {
          problems[field.name] = PARAM_PROBLEMS.tooLarge;
        }
        break;
      }
      default:
        break;
    }
  }
  const from = values.from;
  const to = values.to;
  if (from && to && ISO_DATE.test(from) && ISO_DATE.test(to) && from > to && !problems.to) {
    problems.to = PARAM_PROBLEMS.range;
  }
  return problems;
}

/** The parameters object for `RunReport`: typed values, empty optional fields left out. */
export function toReportParams(
  fields: readonly ParamField[],
  values: ParamValues,
): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  for (const field of fields) {
    const value = (values[field.name] ?? '').trim();
    if (field.kind === 'boolean') {
      params[field.name] = value === 'true';
      continue;
    }
    if (value === '') continue;
    params[field.name] =
      field.kind === 'integer' || field.kind === 'number' ? Number(value) : value;
  }
  return params;
}

/** The URL query of a set of values (what the run page reads back with `initialParamValues`). */
export function toParamQuery(
  fields: readonly ParamField[],
  values: ParamValues,
): Record<string, string> {
  const query: Record<string, string> = {};
  for (const field of fields) {
    const value = (values[field.name] ?? '').trim();
    if (value !== '' && !(field.kind === 'boolean' && value === 'false')) query[field.name] = value;
  }
  return query;
}
