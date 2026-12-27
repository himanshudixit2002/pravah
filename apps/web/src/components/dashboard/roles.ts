import { type Messages } from '@/i18n/messages';

export type RoleLabelKey = keyof Messages['dashboard']['roles'];

const BUILT_IN_ROLES: readonly RoleLabelKey[] = [
  'owner',
  'admin',
  'manager',
  'accountant',
  'cashier',
  'inventory',
  'marketing',
  'viewer',
];

/** Built-in roles have a translated name; an owner-defined custom role shows as "Custom role". */
export function roleLabelKey(roleKey: string): RoleLabelKey {
  return (BUILT_IN_ROLES as readonly string[]).includes(roleKey)
    ? (roleKey as RoleLabelKey)
    : 'custom';
}
