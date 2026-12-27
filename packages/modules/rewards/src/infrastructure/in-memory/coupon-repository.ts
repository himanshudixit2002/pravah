import {
  CommonErrors,
  asId,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type CodeJobProps } from '../../domain/code-job';
import { type CouponProps } from '../../domain/coupon';
import { RewardsErrors } from '../../domain/errors';
import { type CouponFilter, type CouponRepository, type GeneratedCode, type WriteMeta } from '../../domain/ports';
import { type CodeJobId, type CouponId } from '../../domain/types';
import { type InMemoryRewardsStore } from './store';

interface Cursor {
  readonly c: string;
  readonly i: string;
}

export class InMemoryCouponRepository implements CouponRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  insert(coupon: CouponProps, meta: WriteMeta): AsyncResult<CouponProps> {
    if (this.store.codeTaken(coupon.organizationId, coupon.code)) {
      return Promise.resolve(err(RewardsErrors.CodeTaken({ code: coupon.code })));
    }
    const saved = { ...coupon, version: 1, createdAt: meta.at, updatedAt: meta.at, createdBy: meta.actorId };
    this.store.coupons.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  findById(organizationId: OrganizationId, id: CouponId): AsyncResult<CouponProps | null> {
    const c = this.store.coupons.get(id);
    return Promise.resolve(ok(c?.organizationId === organizationId ? c : null));
  }

  findByCode(organizationId: OrganizationId, code: string): AsyncResult<CouponProps | null> {
    const c = [...this.store.coupons.values()].find((x) => x.organizationId === organizationId && x.code === code);
    return Promise.resolve(ok(c ?? null));
  }

  list(organizationId: OrganizationId, filter: CouponFilter, page: PageRequest): AsyncResult<Page<CouponProps>> {
    const cursor = page.cursor ? decodeCursor<Cursor>(page.cursor) : null;
    const rows = [...this.store.coupons.values()]
      .filter((c) => c.organizationId === organizationId)
      .filter((c) => filter.campaignId === undefined || c.campaignId === filter.campaignId)
      .filter((c) => filter.status === undefined || c.status === filter.status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .filter((c) => {
        if (cursor === null) return true;
        const t = new Date(cursor.c).getTime();
        return c.createdAt.getTime() < t || (c.createdAt.getTime() === t && c.id < cursor.i);
      })
      .slice(0, page.limit + 1);
    return Promise.resolve(ok(pageFromRows(rows, page.limit, (c) => encodeCursor({ c: c.createdAt.toISOString(), i: c.id }))));
  }

  setStatus(coupon: CouponProps, expectedVersion: number, meta: WriteMeta): AsyncResult<CouponProps> {
    const current = this.store.coupons.get(coupon.id);
    if (current?.organizationId !== coupon.organizationId) {
      return Promise.resolve(err(RewardsErrors.CouponNotFound({ couponId: coupon.id })));
    }
    if (current.version !== expectedVersion) {
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'coupon', actual: current.version, expected: expectedVersion })));
    }
    const saved = { ...current, status: coupon.status, version: current.version + 1, updatedAt: meta.at };
    this.store.coupons.set(saved.id, saved);
    return Promise.resolve(ok(saved));
  }

  insertGenerated(job: CodeJobProps, codes: readonly GeneratedCode[], meta: WriteMeta): AsyncResult<readonly string[]> {
    const inserted: string[] = [];
    for (const generated of codes) {
      if (this.store.codeTaken(job.organizationId, generated.code)) continue;
      const coupon: CouponProps = {
        id: asId<'CouponId'>(generated.id),
        organizationId: job.organizationId,
        campaignId: job.campaignId,
        code: generated.code,
        type: 'single',
        maxUses: 1,
        usedCount: 0,
        customerId: null,
        discount: null,
        status: 'active',
        expiresAt: job.expiresAt,
        jobId: job.id,
        version: 1,
        createdAt: meta.at,
        updatedAt: meta.at,
        createdBy: job.createdBy,
      };
      this.store.coupons.set(coupon.id, coupon);
      inserted.push(generated.code);
    }
    return Promise.resolve(ok(inserted));
  }

  listForJob(organizationId: OrganizationId, jobId: CodeJobId): AsyncResult<readonly CouponProps[]> {
    return Promise.resolve(
      ok(
        [...this.store.coupons.values()]
          .filter((c) => c.organizationId === organizationId && c.jobId === jobId)
          .sort((a, b) => (a.code < b.code ? -1 : 1)),
      ),
    );
  }
}
