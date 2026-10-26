import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import {
  type BusinessFilter,
  type BusinessOverview,
  type BusinessSummary,
  type StatusChange,
} from '../../domain/business';
import { PlatformAdminErrors } from '../../domain/errors';
import { type AdminWriteMeta, type BusinessDirectory } from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase, type StoredBusiness } from './database';
import { keysetPage } from './keyset';

function matchesQuery(b: StoredBusiness, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return true;
  if (b.id === q || b.gstin?.toLowerCase() === q) return true;
  return [b.displayName, b.legalName, b.slug].some((field) => field.toLowerCase().includes(q));
}

function matches(b: StoredBusiness, filter: BusinessFilter): boolean {
  if (filter.query !== undefined && !matchesQuery(b, filter.query)) return false;
  if (filter.status !== undefined && b.status !== filter.status) return false;
  if (filter.planCode !== undefined && b.planCode !== filter.planCode) return false;
  if (filter.verified !== undefined && (b.verifiedAt !== null) !== filter.verified) return false;
  if (filter.businessType !== undefined && b.businessType !== filter.businessType) return false;
  return true;
}

/** Organizations as the admin console sees them; the twin of `admin_search_businesses` & co. */
export class InMemoryBusinessDirectory implements BusinessDirectory {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  private summary(b: StoredBusiness): BusinessSummary {
    const memberCount = this.db.members.filter(
      (m) => m.organizationId === b.id && m.status === 'active',
    ).length;
    const { branchCount: _branches, closureRequestedAt: _closure, ...summary } = b;
    return { ...summary, memberCount };
  }

  search(filter: BusinessFilter, page: PageRequest): AsyncResult<Page<BusinessSummary>> {
    const rows = [...this.db.businesses.values()].filter((b) => matches(b, filter));
    const paged = keysetPage(rows, (b) => ({ at: b.createdAt, id: b.id }), 'desc', page);
    if (!paged.ok) return Promise.resolve(paged);
    return Promise.resolve(
      ok({
        items: paged.value.items.map((b) => this.summary(b)),
        nextCursor: paged.value.nextCursor,
      }),
    );
  }

  findById(id: OrganizationId): AsyncResult<BusinessSummary | null> {
    const found = this.db.businesses.get(id);
    return Promise.resolve(ok(found === undefined ? null : this.summary(found)));
  }

  overview(id: OrganizationId): AsyncResult<BusinessOverview | null> {
    const b = this.db.businesses.get(id);
    if (b === undefined) return Promise.resolve(ok(null));
    const pending = [...this.db.verifications.values()].find(
      (v) => v.organizationId === id && v.status === 'pending',
    );
    const lastSuspension = [...this.db.adminActions]
      .reverse()
      .find((a) => a.organizationId === id && a.action === ADMIN_ACTIONS.organizationSuspended);
    const suspensionAfter = lastSuspension?.details.after as
      { reason?: unknown } | null | undefined;
    return Promise.resolve(
      ok({
        business: this.summary(b),
        branchCount: b.branchCount,
        suspendedMemberCount: this.db.members.filter(
          (m) => m.organizationId === id && m.status === 'suspended',
        ).length,
        pendingVerificationId: pending?.id ?? null,
        openModerationCases: [...this.db.moderationCases.values()].filter(
          (c) => c.organizationId === id && c.status === 'open',
        ).length,
        openRiskSignals: [...this.db.riskSignals.values()].filter(
          (s) => s.organizationId === id && s.status === 'open',
        ).length,
        closureRequestedAt: b.closureRequestedAt,
        suspensionReason:
          b.status === 'suspended' && typeof suspensionAfter?.reason === 'string'
            ? suspensionAfter.reason
            : null,
      }),
    );
  }

  async changeStatus(change: StatusChange, meta: AdminWriteMeta): AsyncResult<BusinessSummary> {
    const current = this.db.businesses.get(change.organizationId);
    if (current === undefined) {
      return err(PlatformAdminErrors.BusinessNotFound({ organizationId: change.organizationId }));
    }
    // The SQL function locks the row and re-checks; here a concurrent change shows as a moved status.
    if (current.status !== change.from) {
      return err(CommonErrors.InvalidStateTransition({ from: current.status, to: change.to }));
    }
    const recorded = await this.db.recordAudited({
      meta,
      action:
        change.to === 'suspended'
          ? ADMIN_ACTIONS.organizationSuspended
          : ADMIN_ACTIONS.organizationReactivated,
      targetType: 'organization',
      targetId: change.organizationId,
      organizationId: change.organizationId,
      before: { status: change.from },
      after: { ...change.event.payload, status: change.to, reason: change.reason },
    });
    if (!recorded.ok) return recorded;
    const updated: StoredBusiness = { ...current, status: change.to, updatedAt: meta.at };
    this.db.businesses.set(updated.id, updated);
    return ok(this.summary(updated));
  }
}
