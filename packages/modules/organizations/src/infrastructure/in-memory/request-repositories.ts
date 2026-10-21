import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { ClosureRequest } from '../../domain/closure-request';
import { OrganizationErrors } from '../../domain/errors';
import {
  type ClosureRequestRepository,
  type VerificationRequestRepository,
} from '../../domain/ports';
import { VerificationRequest } from '../../domain/verification-request';
import { type InMemoryOrganizationsDatabase } from './database';

export class InMemoryVerificationRequestRepository implements VerificationRequestRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  create(request: VerificationRequest): AsyncResult<VerificationRequest> {
    const p = request.props;
    const pending = [...this.db.verifications.values()].some(
      (v) => v.organizationId === p.organizationId && v.status === 'pending',
    );
    if (pending) return Promise.resolve(err(OrganizationErrors.VerificationPending()));
    this.db.verifications.set(p.id, p);
    return Promise.resolve(ok(VerificationRequest.rehydrate(p)));
  }

  findById(id: string): AsyncResult<VerificationRequest | null> {
    const row = this.db.verifications.get(id);
    return Promise.resolve(ok(row ? VerificationRequest.rehydrate(row) : null));
  }

  findPending(organizationId: OrganizationId): AsyncResult<VerificationRequest | null> {
    const row = [...this.db.verifications.values()].find(
      (v) => v.organizationId === organizationId && v.status === 'pending',
    );
    return Promise.resolve(ok(row ? VerificationRequest.rehydrate(row) : null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly VerificationRequest[]> {
    const rows = [...this.db.verifications.values()]
      .filter((v) => v.organizationId === organizationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Promise.resolve(ok(rows.map((r) => VerificationRequest.rehydrate(r))));
  }
}

/** Mirrors `org_request_closure` / `org_complete_closure` / `org_cancel_closure`. */
export class InMemoryClosureRequestRepository implements ClosureRequestRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  create(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const p = request.props;
    const org = this.db.organizations.get(p.organizationId);
    if (!org)
      return Promise.resolve(err(CommonErrors.NotFound({ organizationId: p.organizationId })));
    const pending = [...this.db.closures.values()].some(
      (c) => c.organizationId === p.organizationId && c.status === 'pending',
    );
    if (pending) return Promise.resolve(err(OrganizationErrors.ClosureAlreadyRequested()));
    this.db.closures.set(p.id, p);
    this.db.organizations.set(org.id, {
      ...org,
      closureRequestedAt: p.createdAt,
      version: org.version + 1,
      updatedAt: p.createdAt,
    });
    return Promise.resolve(ok(ClosureRequest.rehydrate(p)));
  }

  findById(id: string): AsyncResult<ClosureRequest | null> {
    const row = this.db.closures.get(id);
    return Promise.resolve(ok(row ? ClosureRequest.rehydrate(row) : null));
  }

  findPending(organizationId: OrganizationId): AsyncResult<ClosureRequest | null> {
    const row = [...this.db.closures.values()].find(
      (c) => c.organizationId === organizationId && c.status === 'pending',
    );
    return Promise.resolve(ok(row ? ClosureRequest.rehydrate(row) : null));
  }

  complete(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const current = this.db.closures.get(request.id);
    if (!current)
      return Promise.resolve(
        err(OrganizationErrors.ClosureRequestNotFound({ requestId: request.id })),
      );
    const now = this.db.clock.now();
    const next = { ...request.props, updatedAt: now };
    this.db.closures.set(request.id, next);
    const org = this.db.organizations.get(current.organizationId);
    if (org)
      this.db.organizations.set(org.id, {
        ...org,
        status: 'closed',
        version: org.version + 1,
        updatedAt: now,
      });
    return Promise.resolve(ok(ClosureRequest.rehydrate(next)));
  }

  cancel(request: ClosureRequest): AsyncResult<ClosureRequest> {
    const current = this.db.closures.get(request.id);
    if (!current)
      return Promise.resolve(
        err(OrganizationErrors.ClosureRequestNotFound({ requestId: request.id })),
      );
    const now = this.db.clock.now();
    const next = { ...request.props, updatedAt: now };
    this.db.closures.set(request.id, next);
    const org = this.db.organizations.get(current.organizationId);
    if (org)
      this.db.organizations.set(org.id, {
        ...org,
        closureRequestedAt: null,
        version: org.version + 1,
        updatedAt: now,
      });
    return Promise.resolve(ok(ClosureRequest.rehydrate(next)));
  }
}
