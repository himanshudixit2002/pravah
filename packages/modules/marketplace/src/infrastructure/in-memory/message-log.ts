import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type TargetedMessageLog } from '../../domain/ports';
import { type InMemoryMarketplaceStore } from './store';

export class InMemoryTargetedMessageLog implements TargetedMessageLog {
  constructor(private readonly store: InMemoryMarketplaceStore) {}

  latestRecipients(organizationId: OrganizationId, segmentId: string): AsyncResult<UserId[]> {
    const latest = [...this.store.announcements.values()]
      .filter(
        (a) =>
          a.organizationId === organizationId &&
          a.segmentId === segmentId &&
          a.publishedAt !== null,
      )
      .sort(
        (a, b) =>
          (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0) ||
          b.id.localeCompare(a.id),
      )[0];
    if (latest === undefined) return Promise.resolve(ok([]));
    const users = this.store.messageLog
      .filter((row) => row.announcementId === latest.id)
      .map((row) => row.userId);
    return Promise.resolve(ok([...new Set(users)]));
  }

  /** Moves the losers' rows to the survivor; a survivor row for the same announcement wins. */
  fold(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number> {
    let moved = 0;
    const log = this.store.messageLog;
    for (let i = log.length - 1; i >= 0; i -= 1) {
      const row = log[i];
      if (row?.organizationId !== organizationId || !losers.includes(row.customerId)) continue;
      const duplicate = log.some(
        (other) => other.customerId === survivor && other.announcementId === row.announcementId,
      );
      if (duplicate) log.splice(i, 1);
      else log[i] = { ...row, customerId: survivor };
      moved += 1;
    }
    return Promise.resolve(ok(moved));
  }
}
