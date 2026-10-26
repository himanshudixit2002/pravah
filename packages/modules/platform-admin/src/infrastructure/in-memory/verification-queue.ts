import { err, ok, type AsyncResult, type Page, type PageRequest } from '@pravah/kernel';
import { ADMIN_ACTIONS } from '../../domain/admin-action';
import { PlatformAdminErrors } from '../../domain/errors';
import { type AdminWriteMeta, type VerificationQueueRepository } from '../../domain/ports';
import {
  type VerificationQueueFilter,
  type VerificationQueueItem,
} from '../../domain/verification';
import { type InMemoryPlatformAdminDatabase, type StoredVerification } from './database';
import { keysetPage } from './keyset';

/** The verification queue over the in-memory `verification_requests` (`admin_decide_verification`'s twin). */
export class InMemoryVerificationQueue implements VerificationQueueRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  private item(v: StoredVerification): VerificationQueueItem | null {
    const business = this.db.businesses.get(v.organizationId);
    if (business === undefined) return null;
    return {
      ...v,
      businessName: business.displayName,
      businessSlug: business.slug,
      businessStatus: business.status,
    };
  }

  list(
    filter: VerificationQueueFilter,
    page: PageRequest,
  ): AsyncResult<Page<VerificationQueueItem>> {
    const status = filter.status ?? 'pending';
    const rows = [...this.db.verifications.values()]
      .filter((v) => status === 'all' || v.status === status)
      .filter(
        (v) => filter.organizationId === undefined || v.organizationId === filter.organizationId,
      )
      .map((v) => this.item(v))
      .filter((v): v is VerificationQueueItem => v !== null);
    const paged = keysetPage(
      rows,
      (v) => ({ at: v.createdAt, id: v.id }),
      status === 'pending' ? 'asc' : 'desc',
      page,
    );
    return Promise.resolve(paged);
  }

  findById(id: string): AsyncResult<VerificationQueueItem | null> {
    const found = this.db.verifications.get(id);
    return Promise.resolve(ok(found === undefined ? null : this.item(found)));
  }

  async decide(
    decided: VerificationQueueItem,
    meta: AdminWriteMeta,
  ): AsyncResult<VerificationQueueItem> {
    const current = this.db.verifications.get(decided.id);
    if (current === undefined) {
      return err(PlatformAdminErrors.VerificationNotFound({ requestId: decided.id }));
    }
    if (current.status !== 'pending') {
      return err(PlatformAdminErrors.VerificationAlreadyDecided({ requestId: decided.id }));
    }
    const recorded = await this.db.recordAudited({
      meta,
      action: ADMIN_ACTIONS.verificationDecided,
      targetType: 'verification_request',
      targetId: decided.id,
      organizationId: decided.organizationId,
      before: { status: current.status },
      after: {
        organizationId: decided.organizationId,
        requestId: decided.id,
        decision: decided.status,
        reason: decided.reason,
        decidedBy: decided.decidedBy,
        decidedAt: decided.decidedAt?.toISOString() ?? null,
      },
    });
    if (!recorded.ok) return recorded;
    const stored: StoredVerification = {
      ...current,
      status: decided.status,
      decidedBy: decided.decidedBy,
      decidedAt: decided.decidedAt,
      reason: decided.reason,
    };
    this.db.verifications.set(stored.id, stored);
    const item = this.item(stored);
    return item === null
      ? err(PlatformAdminErrors.BusinessNotFound({ organizationId: stored.organizationId }))
      : ok(item);
  }
}
