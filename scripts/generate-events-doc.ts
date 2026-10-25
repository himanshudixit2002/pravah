/**
 * Generates docs/events.md from the typed event catalog: names, versions, payload fields.
 * Run with `pnpm docs:events`.
 */
import { writeFileSync } from 'node:fs';
import { type z } from 'zod';
import { EventCatalog } from '@pravah/events';

interface ZodDefLike {
  type?: string;
  innerType?: z.ZodType;
  element?: z.ZodType;
  entries?: Record<string, string>;
  shape?: Record<string, z.ZodType>;
  checks?: { _zod?: { def?: { format?: string } } }[];
}

function defOf(schema: z.ZodType): ZodDefLike {
  return ((schema as { def?: ZodDefLike }).def ??
    (schema as { _def?: ZodDefLike })._def ??
    {}) as ZodDefLike;
}

function typeLabel(schema: z.ZodType): string {
  const def = defOf(schema);
  const type = String(def.type ?? 'unknown');
  if (type === 'nullable') return `${typeLabel(def.innerType ?? schema)} \\| null`;
  if (type === 'optional') return `${typeLabel(def.innerType ?? schema)} (optional)`;
  if (type === 'enum') return `enum(${Object.values(def.entries ?? {}).join(' \\| ')})`;
  if (type === 'array') return `array of ${typeLabel(def.element ?? schema)}`;
  if (type === 'object') return 'object';
  if (type === 'string') {
    const format = (def.checks ?? []).map((c) => c._zod?.def?.format).find(Boolean);
    return format ? `string (${format})` : 'string';
  }
  return type;
}

function describe(schema: z.ZodType, depth = 0): string[] {
  const indent = '  '.repeat(depth);
  const def = defOf(schema);
  if (def.type !== 'object') return [`${indent}- ${typeLabel(schema)}`];
  const shape = def.shape ?? (schema as z.ZodObject).shape;
  return Object.entries(shape).flatMap(([key, child]) => {
    const cdef = defOf(child);
    const label = `${indent}- \`${key}\`: ${typeLabel(child)}`;
    if (cdef.type === 'object') return [label, ...describe(child, depth + 1)];
    if (cdef.type === 'array' && cdef.element && defOf(cdef.element).type === 'object')
      return [label, ...describe(cdef.element, depth + 1)];
    return [label];
  });
}

const groups = new Map<string, string[]>();
for (const [name, definition] of Object.entries(EventCatalog)) {
  const lines = [`### ${name} (v${definition.version})`, '', ...describe(definition.schema), ''];
  const group = /^(Invoice|CreditNote)/.test(name)
    ? 'Sales'
    : /^(Voucher|Campaign|Claim|Coupon|Reward)/.test(name)
      ? 'Rewards'
      : /^(Draw|Winner|Prize|Points|Loyalty|Referral|InstantWin)/.test(name)
        ? 'Engagement'
        : /^(Payment)/.test(name)
          ? 'Payments'
          : /^(Order|Delivery)/.test(name)
            ? 'Orders'
            : /^(Stock|Inventory)/.test(name)
              ? 'Inventory'
              : /^(Vendor|Expense|Goods)/.test(name)
                ? 'Purchasing'
                : /^(Organization|Member|Branch|Verification)/.test(name)
                  ? 'Organizations and platform'
                  : /^(Customer)/.test(name)
                    ? 'Customers'
                    : /^(Product)/.test(name)
                      ? 'Catalog'
                      : /^(Journal|Period)/.test(name)
                        ? 'Accounting'
                        : /^(User|NewLogin)/.test(name)
                          ? 'Identity'
                          : /^(Subscription|PlanLimit)/.test(name)
                            ? 'Billing'
                            : /^(Business|Announcement)/.test(name)
                              ? 'Marketplace'
                              : /^(Review)/.test(name)
                                ? 'Reviews'
                                : /^(Notification)/.test(name)
                                  ? 'Notifications'
                                  : /^(File)/.test(name)
                                    ? 'Files'
                                    : 'Other';
  groups.set(group, [...(groups.get(group) ?? []), ...lines]);
}

let md = `# Domain event catalog\n\nGenerated from \`packages/events/src/catalog\` by \`pnpm docs:events\`. Every event travels in the envelope \`{ id, name, version, occurredAt, organizationId, actorId, correlationId, causationId, payload }\`; money is \`{ amount: minor-units string, currency }\`, quantities are \`{ scaled: x1000 string, unit }\`. Delivery is at least once through the transactional outbox (ADR-0004); handlers deduplicate by event id.\n\nTotal events: ${Object.keys(EventCatalog).length}\n\n`;
for (const [group, lines] of [...groups.entries()].sort())
  md += `## ${group}\n\n${lines.join('\n')}\n`;
writeFileSync('/Users/himanshudixit/Developer/Products/pravah/docs/events.md', md);
process.stdout.write(`docs/events.md written with ${Object.keys(EventCatalog).length} events\n`);
