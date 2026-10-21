import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type OrganizationId,
} from '@pravah/kernel';
import { Branch } from '../../domain/branch';
import { OrganizationErrors } from '../../domain/errors';
import { type BranchRepository } from '../../domain/ports';
import { type InMemoryOrganizationsDatabase } from './database';

export class InMemoryBranchRepository implements BranchRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  findById(organizationId: OrganizationId, id: BranchId): AsyncResult<Branch | null> {
    const row = this.db.branches.get(id);
    const match = row?.organizationId === organizationId && row.deletedAt === null;
    return Promise.resolve(ok(match ? Branch.rehydrate(row) : null));
  }

  list(
    organizationId: OrganizationId,
    options: { includeInactive?: boolean } = {},
  ): AsyncResult<readonly Branch[]> {
    const rows = [...this.db.branches.values()]
      .filter((b) => b.organizationId === organizationId && b.deletedAt === null)
      .filter((b) => (options.includeInactive ?? false) || b.isActive)
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
    return Promise.resolve(ok(rows.map((r) => Branch.rehydrate(r))));
  }

  countActive(organizationId: OrganizationId): AsyncResult<number> {
    const n = [...this.db.branches.values()].filter(
      (b) => b.organizationId === organizationId && b.isActive && b.deletedAt === null,
    ).length;
    return Promise.resolve(ok(n));
  }

  create(branch: Branch): AsyncResult<Branch> {
    const p = branch.props;
    const codeTaken = [...this.db.branches.values()].some(
      (b) => b.organizationId === p.organizationId && b.code === p.code,
    );
    if (codeTaken)
      return Promise.resolve(err(OrganizationErrors.BranchCodeTaken({ code: p.code })));
    this.db.branches.set(p.id, p);
    return Promise.resolve(ok(Branch.rehydrate(p)));
  }

  save(branch: Branch): AsyncResult<Branch> {
    const current = this.db.branches.get(branch.id);
    if (!current)
      return Promise.resolve(err(OrganizationErrors.BranchNotFound({ branchId: branch.id })));
    if (current.version !== branch.props.version) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'branch', actual: current.version })),
      );
    }
    const next = { ...branch.props, version: current.version + 1, updatedAt: this.db.clock.now() };
    this.db.branches.set(branch.id, next);
    return Promise.resolve(ok(Branch.rehydrate(next)));
  }
}
