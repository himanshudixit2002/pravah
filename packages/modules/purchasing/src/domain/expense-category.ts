import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type IdGenerator,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { DEFAULT_EXPENSE_CATEGORIES, type ExpenseCategoryId } from './types';

/**
 * Expense categories per organization. Keys are stable slugs: accounting maps a category to a
 * ledger account through the role `expense_<key>` (fallback: general expense), so a key never
 * changes once used; the name is free text.
 */
export interface ExpenseCategoryProps {
  readonly id: ExpenseCategoryId;
  readonly organizationId: OrganizationId;
  readonly key: string;
  readonly name: string;
  /** Seeded defaults (rent, salaries, ...); custom ones are created by members. */
  readonly isSystem: boolean;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

const KEY = /^[a-z][a-z0-9_]{1,39}$/;

export function isCategoryKey(value: unknown): value is string {
  return typeof value === 'string' && KEY.test(value);
}

/** "Office Supplies & Stationery" → `office_supplies_stationery` (null when nothing usable is left). */
export function categoryKeyFrom(name: string): string | null {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9_]+/, '')
    .slice(0, 40)
    .replace(/_+$/, '');
  return isCategoryKey(key) ? key : null;
}

export function createExpenseCategory(input: {
  readonly id: ExpenseCategoryId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly key?: string | undefined;
  readonly now: Date;
}): Result<ExpenseCategoryProps, DomainError> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80)
    return err(CommonErrors.ValidationFailed({ field: 'name', reason: '2 to 80 characters' }));
  const key = input.key ?? categoryKeyFrom(name);
  if (key === null || !isCategoryKey(key))
    return err(
      CommonErrors.ValidationFailed({ field: 'key', reason: 'lowercase letters, digits, _' }),
    );
  return ok({
    id: input.id,
    organizationId: input.organizationId,
    key,
    name,
    isSystem: false,
    isActive: true,
    createdAt: input.now,
  });
}

/** The seeded set for an organization (what `purchasing_ensure_categories` inserts). */
export function defaultExpenseCategories(
  organizationId: OrganizationId,
  ids: IdGenerator,
  now: Date,
): ExpenseCategoryProps[] {
  return DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
    id: ids.next<'ExpenseCategoryId'>(),
    organizationId,
    key: c.key,
    name: c.name,
    isSystem: true,
    isActive: true,
    createdAt: now,
  }));
}
