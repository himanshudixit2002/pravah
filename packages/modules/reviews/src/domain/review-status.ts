import { defineStateMachine } from './state-machine';
import { type ReviewStatus } from './types';

/** What can happen to a review's status. */
export const REVIEW_STATUS_EVENTS = ['hide', 'restore', 'remove'] as const;
export type ReviewStatusEvent = (typeof REVIEW_STATUS_EVENTS)[number];

/**
 * visible --hide--> hidden --restore--> visible; visible|hidden --remove--> removed (terminal).
 * `reviews_apply_moderation` and `reviews_delete_own` in SQL follow the same table.
 */
export const reviewStatusMachine = defineStateMachine<ReviewStatus, ReviewStatusEvent>({
  visible: { hide: 'hidden', remove: 'removed' },
  hidden: { restore: 'visible', remove: 'removed' },
  removed: {},
});

/** `ReviewModerated.action` as platform-admin publishes it (a dismissed report approves). */
export const MODERATION_ACTIONS = ['approved', 'hidden', 'removed'] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

const TARGET: Readonly<Record<ModerationAction, ReviewStatus>> = {
  approved: 'visible',
  hidden: 'hidden',
  removed: 'removed',
};

const EVENT_TO: Readonly<Record<ReviewStatus, ReviewStatusEvent>> = {
  visible: 'restore',
  hidden: 'hide',
  removed: 'remove',
};

/** The status a moderation action asks for. */
export function moderationTarget(action: ModerationAction): ReviewStatus {
  return TARGET[action];
}

/**
 * The transition a moderation action needs from `current`, or `null` when nothing changes: the
 * review is already where the action wants it, or it was removed (terminal: an approval delivered
 * late never resurrects a review whose slot may already hold a new one).
 */
export function moderationEvent(
  current: ReviewStatus,
  action: ModerationAction,
): ReviewStatusEvent | null {
  const target = TARGET[action];
  if (current === target || reviewStatusMachine.isTerminal(current)) return null;
  return EVENT_TO[target];
}
