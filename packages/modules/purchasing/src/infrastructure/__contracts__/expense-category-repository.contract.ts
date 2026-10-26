import { type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { createExpenseCategory } from '../../domain/expense-category';
import { type ExpenseCategoryRepository } from '../../domain/ports';
import { DEFAULT_EXPENSE_CATEGORIES, type ExpenseCategoryId } from '../../domain/types';

export interface ExpenseCategoryRepositoryFixture {
  readonly categories: ExpenseCategoryRepository;
  readonly organizationId: OrganizationId;
  nextId(): string;
  now(): Date;
}

/** Every `ExpenseCategoryRepository` adapter: idempotent seeding and unique keys. */
export const expenseCategoryRepositoryContract: ContractSuite<ExpenseCategoryRepositoryFixture> = (
  factory,
) => {
  it('seeds the default categories once', async () => {
    const f = await factory();
    const first = await f.categories.ensureDefaults(f.organizationId);
    const again = await f.categories.ensureDefaults(f.organizationId);
    const keys = (r: typeof first) => (r.ok ? r.value.map((c) => c.key).sort() : []);
    expect(keys(first)).toEqual(DEFAULT_EXPENSE_CATEGORIES.map((c) => c.key).sort());
    expect(keys(again)).toEqual(keys(first));
    expect(first.ok && first.value.every((c) => c.isSystem && c.isActive)).toBe(true);
  });

  it('adds custom categories and refuses a taken key', async () => {
    const f = await factory();
    await f.categories.ensureDefaults(f.organizationId);
    const custom = createExpenseCategory({
      id: f.nextId() as ExpenseCategoryId,
      organizationId: f.organizationId,
      name: 'Repairs',
      now: f.now(),
    });
    if (!custom.ok) throw new Error('category');
    const inserted = await f.categories.insert(custom.value);
    expect(inserted.ok && inserted.value).toMatchObject({ key: 'repairs', isSystem: false });
    const found = await f.categories.findByKey(f.organizationId, 'repairs');
    expect(found.ok && found.value?.name).toBe('Repairs');
    const taken = await f.categories.insert({
      ...custom.value,
      id: f.nextId() as ExpenseCategoryId,
      key: 'rent',
    });
    expect(!taken.ok && taken.error.code).toBe('PURCHASING_CATEGORY_KEY_TAKEN');
    expect(await f.categories.findByKey(f.organizationId, 'nothing_here')).toEqual({
      ok: true,
      value: null,
    });
  });
};
