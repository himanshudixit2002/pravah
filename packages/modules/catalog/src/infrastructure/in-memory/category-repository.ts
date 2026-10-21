import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type InMemoryCatalogDatabase } from './database';
import { Category, descendantsOf, planMove, type CategoryProps } from '../../domain/category';
import { CatalogErrors } from '../../domain/errors';
import { type CategoryRemoval, type CategoryRepository } from '../../domain/ports';
import { type CategoryId } from '../../domain/types';

/** Map-backed `CategoryRepository`; `move` and `remove` reproduce the SQL functions' subtree effects. */
export class InMemoryCategoryRepository implements CategoryRepository {
  constructor(private readonly db: InMemoryCatalogDatabase) {}

  insert(category: Category): AsyncResult<Category> {
    const props = category.snapshot();
    if (this.db.categories.has(props.id))
      return Promise.resolve(err(CommonErrors.Conflict({ id: props.id })));
    if (this.slugTaken(props))
      return Promise.resolve(err(CatalogErrors.SlugTaken({ slug: props.slug })));
    this.db.categories.set(props.id, props);
    return Promise.resolve(ok(Category.rehydrate(props)));
  }

  save(category: Category): AsyncResult<Category> {
    const props = category.snapshot();
    const existing = this.db.categories.get(props.id);
    if (existing?.organizationId !== props.organizationId) {
      return Promise.resolve(err(CatalogErrors.CategoryNotFound({ categoryId: props.id })));
    }
    if (existing.version !== props.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            id: props.id,
            expected: props.version,
            actual: existing.version,
          }),
        ),
      );
    }
    if (this.slugTaken(props))
      return Promise.resolve(err(CatalogErrors.SlugTaken({ slug: props.slug })));
    const stored: CategoryProps = { ...props, version: existing.version + 1 };
    this.db.categories.set(props.id, stored);
    return Promise.resolve(ok(Category.rehydrate(stored)));
  }

  findById(organizationId: OrganizationId, id: CategoryId): AsyncResult<Category | null> {
    const props = this.db.categories.get(id);
    const live = props?.organizationId === organizationId && props.deletedAt === null;
    return Promise.resolve(ok(live ? Category.rehydrate(props) : null));
  }

  listAll(organizationId: OrganizationId): AsyncResult<CategoryProps[]> {
    return Promise.resolve(
      ok(
        this.db
          .categoriesOf(organizationId)
          .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      ),
    );
  }

  slugExists(
    organizationId: OrganizationId,
    parentId: CategoryId | null,
    slug: string,
    excludeId?: CategoryId,
  ): AsyncResult<boolean> {
    return Promise.resolve(
      ok(
        this.db
          .categoriesOf(organizationId)
          .some((c) => c.parentId === parentId && c.slug === slug && c.id !== excludeId),
      ),
    );
  }

  move(
    organizationId: OrganizationId,
    id: CategoryId,
    newParentId: CategoryId | null,
  ): AsyncResult<Category> {
    const category = this.db.categories.get(id);
    if (category?.organizationId !== organizationId || category.deletedAt !== null) {
      return Promise.resolve(err(CatalogErrors.CategoryNotFound({ categoryId: id })));
    }
    const parent = newParentId === null ? null : this.db.categories.get(newParentId);
    if (
      parent === undefined ||
      (parent !== null && (parent.deletedAt !== null || parent.organizationId !== organizationId))
    ) {
      return Promise.resolve(err(CatalogErrors.CategoryNotFound({ categoryId: newParentId })));
    }
    const all = this.db.categoriesOf(organizationId);
    const plan = planMove(category, parent, descendantsOf(category, all));
    if (!plan.ok) return Promise.resolve(plan);
    if (this.slugTaken({ ...category, parentId: parent === null ? null : parent.id })) {
      return Promise.resolve(err(CatalogErrors.SlugTaken({ slug: category.slug })));
    }
    const now = this.db.clock.now();
    for (const update of plan.value) {
      const current = this.db.categories.get(update.id);
      if (current === undefined) continue;
      this.db.categories.set(update.id, {
        ...current,
        parentId: update.parentId,
        path: update.path,
        depth: update.depth,
        version: current.version + 1,
        updatedAt: now,
      });
    }
    const moved = this.db.categories.get(id);
    return Promise.resolve(ok(Category.rehydrate(moved ?? category)));
  }

  remove(
    organizationId: OrganizationId,
    id: CategoryId,
    reassignTo: CategoryId | null,
  ): AsyncResult<CategoryRemoval> {
    const category = this.db.categories.get(id);
    if (category?.organizationId !== organizationId || category.deletedAt !== null) {
      return Promise.resolve(err(CatalogErrors.CategoryNotFound({ categoryId: id })));
    }
    if (reassignTo !== null) {
      const target = this.db.categories.get(reassignTo);
      if (target?.organizationId !== organizationId || target.deletedAt !== null) {
        return Promise.resolve(err(CatalogErrors.CategoryNotFound({ categoryId: reassignTo })));
      }
    }
    const now = this.db.clock.now();
    const subtree = [category, ...descendantsOf(category, this.db.categoriesOf(organizationId))];
    const ids = new Set(subtree.map((c) => c.id as string));
    for (const node of subtree) {
      this.db.categories.set(node.id, {
        ...node,
        deletedAt: now,
        updatedAt: now,
        version: node.version + 1,
      });
    }
    let reassigned = 0;
    for (const product of this.db.productsOf(organizationId)) {
      if (product.categoryId !== null && ids.has(product.categoryId)) {
        this.db.products.set(product.id, {
          ...product,
          categoryId: reassignTo,
          updatedAt: now,
          version: product.version + 1,
        });
        reassigned += 1;
      }
    }
    return Promise.resolve(
      ok({ deletedCategories: subtree.length, reassignedProducts: reassigned }),
    );
  }

  private slugTaken(
    props: Pick<CategoryProps, 'id' | 'organizationId' | 'parentId' | 'slug'>,
  ): boolean {
    return this.db
      .categoriesOf(props.organizationId)
      .some((c) => c.id !== props.id && c.parentId === props.parentId && c.slug === props.slug);
  }
}
