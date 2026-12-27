import { defineStateMachine } from '../state-machine';

/**
 * draft → scheduled (seed committed, public, entries open) → committed (entries closed, entry list hash
 * published) → running (participants and exclusions frozen) → completed | cancelled.
 */
export const DRAW_STATUSES = [
  'draft',
  'scheduled',
  'committed',
  'running',
  'completed',
  'cancelled',
] as const;
export type DrawStatus = (typeof DRAW_STATUSES)[number];

export const DRAW_EVENTS = ['schedule', 'commit', 'start', 'complete', 'cancel'] as const;
export type DrawEvent = (typeof DRAW_EVENTS)[number];

export const drawStatusMachine = defineStateMachine<DrawStatus, DrawEvent>({
  draft: { schedule: 'scheduled', cancel: 'cancelled' },
  scheduled: { commit: 'committed', cancel: 'cancelled' },
  committed: { start: 'running', cancel: 'cancelled' },
  // A running draw has a fixed outcome: it can only finish (and resume after a crash).
  running: { complete: 'completed' },
  completed: {},
  cancelled: {},
});

/** `scheduled`: runs by itself at `scheduledAt`. `manual`: the organiser runs it after commit. */
export const DRAW_MODES = ['scheduled', 'manual'] as const;
export type DrawMode = (typeof DRAW_MODES)[number];

/** Where the public entropy value comes from (ADR-0110). */
export const ENTROPY_SOURCES = ['announced', 'draw_date'] as const;
export type EntropySource = (typeof ENTROPY_SOURCES)[number];
