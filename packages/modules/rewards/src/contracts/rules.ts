import { z } from 'zod';
import { defaultRegistries } from '../domain/rules/defaults';
import { type ParamDefinition, type ParamSpec } from '../domain/rules/params';
import { type RuleRegistries } from '../domain/rules/registry';
import { RULE_DSL_VERSION, type Condition, type LeafCondition } from '../domain/rules/types';
import { RULE_LIMITS, checkRuleSet } from '../domain/rules/validate';

/** The Zod schema of one parameter, derived from its declarative spec. */
function paramSchema(def: ParamDefinition): z.ZodType {
  let schema: z.ZodType;
  switch (def.kind) {
    case 'money':
      schema = z.string().regex(/^\d{1,12}$/, 'minor units as a non-negative integer string');
      break;
    case 'int':
      schema = z.number().int().min(def.min).max(def.max);
      break;
    case 'quantity':
      schema = z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, 'a quantity with at most 3 decimals');
      break;
    case 'uuid':
      schema = z.uuid();
      break;
    case 'uuids':
      schema = z.array(z.uuid()).min(def.min).max(def.max);
      break;
    case 'enum': {
      const values = def.values;
      schema = z.string().refine((v) => values.includes(v), `one of ${values.join(', ')}`);
      break;
    }
    case 'enums': {
      const values = def.values;
      schema = z
        .array(z.string().refine((v) => values.includes(v), `one of ${values.join(', ')}`))
        .min(def.min)
        .max(def.max);
      break;
    }
    case 'ints':
      schema = z.array(z.number().int().min(def.min).max(def.max)).min(def.minItems).max(def.maxItems);
      break;
    case 'time':
      schema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time HH:MM');
      break;
    case 'date':
      schema = z.iso.date();
      break;
    case 'text': {
      const text = z.string().min(def.minLength).max(def.maxLength);
      schema = def.pattern === null ? text : text.regex(new RegExp(def.pattern));
      break;
    }
    case 'bool':
      schema = z.boolean();
      break;
  }
  return def.optional ? schema.optional() : schema;
}

/** `{ type: <literal>, ...params }`, strict: the builder form for one condition or action type. */
export function nodeSchema(type: string, spec: ParamSpec) {
  const shape: Record<string, z.ZodType> = { type: z.literal(type) };
  for (const [name, def] of Object.entries(spec)) shape[name] = paramSchema(def);
  return z.strictObject(shape);
}

function leafSchema(entries: readonly (readonly [string, { readonly params: ParamSpec }])[], what: string) {
  const byType = new Map(entries.map(([type, s]) => [type, nodeSchema(type, s.params)]));
  return z.looseObject({ type: z.string() }).superRefine((node, ctx) => {
    const schema = byType.get(node.type);
    if (!schema) {
      ctx.addIssue({ code: 'custom', message: `unknown ${what} type ${node.type}`, path: ['type'] });
      return;
    }
    const parsed = schema.safeParse(node);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
    }
  });
}

/**
 * Builds the rule DSL schema for a set of registries: structure from Zod (typed for the campaign
 * builder), then the domain validator for everything else (unique ids, limits, cross-field rules), so
 * the UI and the server accept exactly the same documents.
 */
export function buildRuleSchema(registries: RuleRegistries) {
  const leaf = leafSchema(registries.conditions.entries(), 'condition');
  const condition: z.ZodType<Condition> = z.lazy(() =>
    z.union([
      z.strictObject({ all: z.array(condition).min(1).max(RULE_LIMITS.maxGroupSize) }),
      z.strictObject({ any: z.array(condition).min(1).max(RULE_LIMITS.maxGroupSize) }),
      z.strictObject({ not: condition }),
      leaf.transform((node): LeafCondition => node),
    ]),
  );
  const action = leafSchema(registries.actions.entries(), 'action');
  const rule = z.strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/),
    name: z.string().trim().min(1).max(RULE_LIMITS.maxNameLength),
    priority: z.number().int().min(RULE_LIMITS.minPriority).max(RULE_LIMITS.maxPriority),
    when: condition,
    then: z.array(action).min(1).max(RULE_LIMITS.maxActionsPerRule),
    stopProcessing: z.boolean().optional(),
  });
  return z
    .strictObject({ v: z.literal(RULE_DSL_VERSION), rules: z.array(rule).max(RULE_LIMITS.maxRules) })
    .superRefine((ruleSet, ctx) => {
      for (const issue of checkRuleSet(ruleSet, registries).issues) {
        ctx.addIssue({ code: 'custom', message: `${issue.path}: ${issue.message}`, path: [] });
      }
    });
}

/** The built-in rule DSL (version 1): what `campaigns.rules` stores and the campaign builder edits. */
export const RuleSchema = buildRuleSchema(defaultRegistries());
export type RuleSetInput = z.input<typeof RuleSchema>;

/** Per-type parameter forms of the built-in conditions and actions, for the builder UI. */
export const conditionParamSchemas = Object.fromEntries(
  defaultRegistries()
    .conditions.entries()
    .map(([type, s]) => [type, nodeSchema(type, s.params)]),
);
export const actionParamSchemas = Object.fromEntries(
  defaultRegistries()
    .actions.entries()
    .map(([type, s]) => [type, nodeSchema(type, s.params)]),
);

export const RuleIssueSchema = z.object({ path: z.string(), message: z.string() });
export const ValidateRulesInputSchema = z.object({ rules: z.unknown() });
export const ValidateRulesOutputSchema = z.object({
  valid: z.boolean(),
  issues: z.array(RuleIssueSchema),
  features: z.array(z.string()),
  stages: z.array(z.enum(['checkout', 'post_purchase'])),
});
export type ValidateRulesInput = z.input<typeof ValidateRulesInputSchema>;
export type ValidateRulesOutput = z.infer<typeof ValidateRulesOutputSchema>;
