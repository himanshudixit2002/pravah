import { type OrganizationId } from '@pravah/kernel';
import { maskName } from './name-masker';
import { type DrawId, type WinnerId } from './types';

/** One line of the recent-winners ticker. Only the masked name ever leaves the module. */
export interface WinnerTickerEntry {
  readonly winnerId: WinnerId;
  readonly organizationId: OrganizationId;
  readonly drawId: DrawId;
  readonly maskedName: string;
  readonly prizeName: string;
  readonly announcedAt: Date;
}

export interface WinnerAnnouncement {
  readonly organizationId: string;
  readonly drawId: string;
  readonly winnerId: string;
  readonly prizeName: string;
}

export function tickerEntry(
  announcement: WinnerAnnouncement,
  customerName: string | null,
  announcedAt: Date,
): WinnerTickerEntry {
  return {
    winnerId: announcement.winnerId as WinnerId,
    organizationId: announcement.organizationId as OrganizationId,
    drawId: announcement.drawId as DrawId,
    maskedName: maskName(customerName ?? ''),
    prizeName: announcement.prizeName.trim().slice(0, 120) || 'Prize',
    announcedAt,
  };
}

export function compareNewestFirst(a: WinnerTickerEntry, b: WinnerTickerEntry): number {
  return b.announcedAt.getTime() - a.announcedAt.getTime() || a.winnerId.localeCompare(b.winnerId);
}
