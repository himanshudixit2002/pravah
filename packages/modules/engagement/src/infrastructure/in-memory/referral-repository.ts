import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { EngagementErrors } from '../../domain/errors';
import { type ReferralId } from '../../domain/ids';
import { type ReferralListQuery, type ReferralRepository } from '../../domain/ports';
import {
  Referral,
  type ReferralCodeProps,
  type ReferralStatus,
} from '../../domain/referral/referral';
import { newestFirstPage } from '../cursor';
import { type InMemoryEngagementStore } from './store';

export class InMemoryReferralRepository implements ReferralRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  private transition(referral: Referral, from: readonly ReferralStatus[]): AsyncResult<Referral> {
    const stored = this.store.referrals.get(referral.id);
    if (!stored)
      return Promise.resolve(err(EngagementErrors.ReferralNotFound({ referralId: referral.id })));
    if (!from.includes(stored.status)) {
      return Promise.resolve(
        err(CommonErrors.InvalidStateTransition({ from: stored.status, to: referral.status })),
      );
    }
    this.store.referrals.set(referral.id, referral.snapshot());
    return Promise.resolve(ok(Referral.rehydrate(referral.snapshot())));
  }

  findCodeForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<ReferralCodeProps | null> {
    const resolved = this.store.resolveCustomer(organizationId, customerId);
    const code = [...this.store.referralCodes.values()].find(
      (c) => c.organizationId === organizationId && c.customerId === resolved,
    );
    return Promise.resolve(ok(code ?? null));
  }

  findCode(code: string): AsyncResult<ReferralCodeProps | null> {
    const found = [...this.store.referralCodes.values()].find((c) => c.code === code);
    if (!found) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({
        ...found,
        customerId: this.store.resolveCustomer(found.organizationId, found.customerId),
      }),
    );
  }

  insertCode(code: ReferralCodeProps): AsyncResult<ReferralCodeProps> {
    const taken = [...this.store.referralCodes.values()].some(
      (c) =>
        c.code === code.code ||
        (c.organizationId === code.organizationId && c.customerId === code.customerId),
    );
    if (taken) return Promise.resolve(err(CommonErrors.Conflict({ record: 'referral_code' })));
    this.store.referralCodes.set(code.id, code);
    return Promise.resolve(ok(code));
  }

  findById(organizationId: OrganizationId, id: ReferralId): AsyncResult<Referral | null> {
    const row = this.store.referrals.get(id);
    return Promise.resolve(
      ok(row?.organizationId === organizationId ? Referral.rehydrate(row) : null),
    );
  }

  findForReferred(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<Referral | null> {
    const resolved = this.store.resolveCustomer(organizationId, customerId);
    const row = [...this.store.referrals.values()].find(
      (r) => r.organizationId === organizationId && r.referredCustomerId === resolved,
    );
    return Promise.resolve(ok(row ? Referral.rehydrate(row) : null));
  }

  countDeviceReferrals(
    organizationId: OrganizationId,
    deviceId: string,
    since: Date,
  ): AsyncResult<number> {
    return Promise.resolve(
      ok(
        [...this.store.referrals.values()].filter(
          (r) =>
            r.organizationId === organizationId &&
            r.referredDeviceId === deviceId &&
            r.createdAt.getTime() >= since.getTime(),
        ).length,
      ),
    );
  }

  countForReferrer(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<number> {
    return Promise.resolve(
      ok(
        [...this.store.referrals.values()].filter(
          (r) =>
            r.organizationId === organizationId &&
            r.referrerCustomerId === customerId &&
            r.status !== 'rejected',
        ).length,
      ),
    );
  }

  insert(referral: Referral): AsyncResult<Referral> {
    const r = referral.snapshot();
    if (
      [...this.store.referrals.values()].some(
        (x) =>
          x.organizationId === r.organizationId && x.referredCustomerId === r.referredCustomerId,
      )
    ) {
      return Promise.resolve(err(EngagementErrors.ReferralAlreadyReferred()));
    }
    this.store.referrals.set(r.id, r);
    return Promise.resolve(ok(Referral.rehydrate(r)));
  }

  qualify(referral: Referral): AsyncResult<Referral> {
    return this.transition(referral, ['pending']);
  }

  reject(referral: Referral): AsyncResult<Referral> {
    return this.transition(referral, ['pending', 'qualified']);
  }

  markRewarded(referral: Referral): AsyncResult<Referral> {
    return this.transition(referral, ['qualified', 'rewarded']);
  }

  list(query: ReferralListQuery): AsyncResult<Page<Referral>> {
    const rows = [...this.store.referrals.values()].filter(
      (r) =>
        r.organizationId === query.organizationId &&
        (query.status === undefined || r.status === query.status),
    );
    const page = newestFirstPage(rows, query.page.limit, query.page.cursor, (r) => ({
      at: r.createdAt,
      id: r.id,
    }));
    if (!page.ok) return Promise.resolve(page);
    return Promise.resolve(
      ok({
        items: page.value.items.map((r) => Referral.rehydrate(r)),
        nextCursor: page.value.nextCursor,
      }),
    );
  }
}
