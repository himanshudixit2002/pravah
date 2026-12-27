'use client';

import { useTranslations } from 'next-intl';
import type { ErrorMessageKey } from '@/i18n/errors';
import type { Messages } from '@/i18n/messages';
import type { ActionError } from '@/lib/actions/action-result';

type InventoryErrorKey = keyof Messages['dashboard']['inventory']['errors'];

interface Lookup<TKey extends string> {
  (key: TKey): string;
  has(key: string): boolean;
}

/**
 * Friendly text for an inventory failure. Inventory's codes (`INSUFFICIENT_STOCK`,
 * `INVENTORY_*`) are not in the shared `errors` catalog yet (SHELL_REQUESTS catalog #2), so
 * `defineAction` sends them with the generic message; this looks the code up in
 * `dashboard.inventory.errors` first and keeps the action's message otherwise.
 */
export function useInventoryErrors(): {
  readonly text: (code: string) => string | undefined;
  readonly message: (error: ActionError) => string;
} {
  const errors: Lookup<ErrorMessageKey> = useTranslations('errors');
  const inventory: Lookup<InventoryErrorKey> = useTranslations('dashboard.inventory.errors');
  const text = (code: string): string | undefined => {
    if (inventory.has(code)) return inventory(code as InventoryErrorKey);
    if (errors.has(code)) return errors(code as ErrorMessageKey);
    return undefined;
  };
  return { text, message: (error) => (inventory.has(error.code) ? (text(error.code) ?? error.message) : error.message) };
}
