import { type OrganizationId, type UserId } from '@pravah/kernel';
import {
  type ActorKind,
  type HistoryEntryId,
  type HistoryKind,
  type NoteVisibility,
  type OrderId,
  type OrderStatus,
} from './types';

/** Who did something to an order. `userId` is null for the event worker. */
export interface Actor {
  readonly kind: ActorKind;
  readonly userId: UserId | null;
}

export const SYSTEM_ACTOR: Actor = { kind: 'system', userId: null };

/** One row of `order_status_history`: a status change, a note, or another fact on the timeline. */
export interface HistoryEntry {
  readonly id: HistoryEntryId;
  readonly orderId: OrderId;
  readonly organizationId: OrganizationId;
  readonly kind: HistoryKind;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus | null;
  readonly note: string | null;
  readonly visibility: NoteVisibility;
  readonly actorKind: ActorKind;
  readonly actorId: UserId | null;
  readonly at: Date;
  /** Small structured facts (tracking number, payment id, OTP outcome); never secrets. */
  readonly meta: Readonly<Record<string, string | number | boolean | null>>;
}

/** An entry before the repository gives it an id and stores it. */
export type HistoryDraft = Omit<HistoryEntry, 'id' | 'orderId' | 'organizationId'>;

export function historyDraft(
  kind: HistoryKind,
  actor: Actor,
  at: Date,
  fields: Partial<
    Pick<HistoryDraft, 'fromStatus' | 'toStatus' | 'note' | 'visibility' | 'meta'>
  > = {},
): HistoryDraft {
  return {
    kind,
    fromStatus: fields.fromStatus ?? null,
    toStatus: fields.toStatus ?? null,
    note: fields.note ?? null,
    visibility: fields.visibility ?? 'customer',
    actorKind: actor.kind,
    actorId: actor.userId,
    at,
    meta: fields.meta ?? {},
  };
}

/** What a customer sees: everything except the business's internal notes. */
export function customerTimeline(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return entries.filter((e) => e.visibility === 'customer');
}

/** Oldest first, ties by id, the order both adapters return. */
export function sortTimeline(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort(
    (a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
