import {
  asId,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type CodeJobProps } from '../../domain/code-job';
import { RewardsErrors } from '../../domain/errors';
import { pendingEvent } from '../../domain/pending-event';
import { type GeneratedCode, type VoucherFilter, type VoucherRepository, type WriteMeta } from '../../domain/ports';
import { type CodeJobId, type VoucherId } from '../../domain/types';
import {
  applyVoucherEvent,
  isOpen,
  isPastExpiry,
  voucherExpiredEvent,
  voucherExpiringEvent,
  type VoucherProps,
  type VoucherTransition,
} from '../../domain/voucher';
import { type InMemoryRewardsStore } from './store';

interface Cursor {
  readonly c: string;
  readonly i: string;
}

export class InMemoryVoucherRepository implements VoucherRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  findById(organizationId: OrganizationId, id: VoucherId): AsyncResult<VoucherProps | null> {
    const v = this.store.vouchers.get(id);
    return Promise.resolve(ok(v?.organizationId === organizationId ? v : null));
  }

  findByCode(organizationId: OrganizationId, code: string): AsyncResult<VoucherProps | null> {
    const v = [...this.store.vouchers.values()].find((x) => x.organizationId === organizationId && x.code === code);
    return Promise.resolve(ok(v ?? null));
  }

  list(organizationId: OrganizationId, filter: VoucherFilter, page: PageRequest): AsyncResult<Page<VoucherProps>> {
    const cursor = page.cursor ? decodeCursor<Cursor>(page.cursor) : null;
    const rows = [...this.store.vouchers.values()]
      .filter((v) => v.organizationId === organizationId)
      .filter((v) => filter.campaignId === undefined || v.campaignId === filter.campaignId)
      .filter((v) => filter.status === undefined || v.status === filter.status)
      .filter((v) => filter.customerId === undefined || v.customerId === filter.customerId)
      .filter((v) => filter.code === undefined || v.code.includes(filter.code.toUpperCase()))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .filter((v) => {
        if (cursor === null) return true;
        const t = new Date(cursor.c).getTime();
        return v.createdAt.getTime() < t || (v.createdAt.getTime() === t && v.id < cursor.i);
      })
      .slice(0, page.limit + 1);
    return Promise.resolve(ok(pageFromRows(rows, page.limit, (v) => encodeCursor({ c: v.createdAt.toISOString(), i: v.id }))));
  }

  transitions(organizationId: OrganizationId, voucherId: VoucherId): AsyncResult<readonly VoucherTransition[]> {
    return Promise.resolve(
      ok(this.store.voucherTransitions.filter((t) => t.organizationId === organizationId && t.voucherId === voucherId)),
    );
  }

  async claim(organizationId: OrganizationId, voucherId: VoucherId, customerId: CustomerId, meta: WriteMeta): AsyncResult<VoucherProps> {
    const v = this.store.vouchers.get(voucherId);
    if (v?.organizationId !== organizationId) return err(RewardsErrors.VoucherNotFound({ voucherId }));
    if (v.customerId !== null && v.customerId !== customerId) return err(RewardsErrors.NotForCustomer({ voucherId }));
    if (isPastExpiry(v, meta.at)) return err(RewardsErrors.Expired({ voucherId }));
    const changed = applyVoucherEvent(v, 'claim', meta.at, meta.actorId, { customerId }, 'claimed by customer');
    if (!changed.ok) return changed;
    this.store.vouchers.set(voucherId, changed.value.voucher);
    this.store.voucherTransitions.push(changed.value.transition);
    const c = changed.value.voucher;
    // A bulk code becomes the customer's: tell notifications and reporting it was issued to them.
    if (v.customerId === null) {
      await this.store.emit(
        [
          pendingEvent('VoucherIssued', {
            organizationId: c.organizationId,
            voucherId: c.id,
            campaignId: c.campaignId,
            customerId,
            tierKey: c.tierKey,
            value: c.value === null ? null : c.value.toJSON(),
            giftId: c.giftId,
            expiresAt: c.expiresAt?.toISOString() ?? null,
            sourceInvoiceId: null,
          }),
        ],
        meta,
        organizationId,
      );
    }
    return ok(c);
  }

  async expireDue(limit: number, meta: WriteMeta): AsyncResult<number> {
    const due = [...this.store.vouchers.values()]
      .filter((v) => isOpen(v) && isPastExpiry(v, meta.at))
      .sort((a, b) => (a.expiresAt?.getTime() ?? 0) - (b.expiresAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
    for (const v of due) {
      const changed = applyVoucherEvent(v, 'expire', meta.at, meta.actorId, {}, 'expired');
      if (!changed.ok) return changed;
      this.store.vouchers.set(v.id, changed.value.voucher);
      this.store.voucherTransitions.push(changed.value.transition);
      await this.store.emit([voucherExpiredEvent(changed.value.voucher, meta.at)], meta, v.organizationId);
    }
    return ok(due.length);
  }

  async remindExpiring(withinMs: number, limit: number, meta: WriteMeta): AsyncResult<number> {
    const horizon = meta.at.getTime() + withinMs;
    const due = [...this.store.vouchers.values()]
      .filter(
        (v) =>
          isOpen(v) &&
          v.customerId !== null &&
          v.expiryRemindedAt === null &&
          v.expiresAt !== null &&
          v.expiresAt.getTime() > meta.at.getTime() &&
          v.expiresAt.getTime() <= horizon,
      )
      .sort((a, b) => (a.expiresAt?.getTime() ?? 0) - (b.expiresAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
    for (const v of due) {
      const reminded = { ...v, expiryRemindedAt: meta.at, updatedAt: meta.at };
      this.store.vouchers.set(v.id, reminded);
      await this.store.emit([voucherExpiringEvent(reminded)], meta, v.organizationId);
    }
    return ok(due.length);
  }

  insertGenerated(job: CodeJobProps, codes: readonly GeneratedCode[], meta: WriteMeta): AsyncResult<readonly string[]> {
    const inserted: string[] = [];
    for (const generated of codes) {
      if (this.store.codeTaken(job.organizationId, generated.code)) continue;
      const voucher: VoucherProps = {
        id: asId<'VoucherId'>(generated.id),
        organizationId: job.organizationId,
        campaignId: job.campaignId,
        code: generated.code,
        codeType: 'single_use',
        status: 'generated',
        customerId: null,
        value: job.voucherValue,
        giftId: job.giftId,
        tierKey: job.tierKey,
        issuedAt: null,
        claimedAt: null,
        redeemedAt: null,
        expiresAt: job.expiresAt,
        revokedAt: null,
        revokeReason: null,
        sourceType: 'bulk',
        sourceId: job.id,
        sourceInvoiceId: null,
        redeemedInvoiceId: null,
        redeemedBranchId: null,
        qrSignature: generated.qrSignature,
        grantId: null,
        jobId: job.id,
        expiryRemindedAt: null,
        version: 1,
        createdAt: meta.at,
        updatedAt: meta.at,
      };
      this.store.vouchers.set(voucher.id, voucher);
      this.store.voucherTransitions.push({
        voucherId: voucher.id,
        organizationId: voucher.organizationId,
        from: null,
        to: 'generated',
        at: meta.at,
        by: meta.actorId,
        reason: `bulk:${job.id}`,
      });
      inserted.push(generated.code);
    }
    return Promise.resolve(ok(inserted));
  }

  listForJob(organizationId: OrganizationId, jobId: CodeJobId): AsyncResult<readonly VoucherProps[]> {
    return Promise.resolve(
      ok(
        [...this.store.vouchers.values()]
          .filter((v) => v.organizationId === organizationId && v.jobId === jobId)
          .sort((a, b) => (a.code < b.code ? -1 : 1)),
      ),
    );
  }
}
