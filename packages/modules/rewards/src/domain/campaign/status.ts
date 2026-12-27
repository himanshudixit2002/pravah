import { defineStateMachine } from '../state-machine';
import { type CampaignEvent, type CampaignStatus } from '../types';

/**
 * draft → scheduled → active → paused → ended → archived. `activate` from draft or scheduled starts now;
 * `schedule` parks a draft until its start; `unschedule` returns it to draft for edits; a scheduled
 * campaign can be cancelled (`end`); a draft can be discarded (`archive`).
 */
export const campaignStatusMachine = defineStateMachine<CampaignStatus, CampaignEvent>({
  draft: { schedule: 'scheduled', activate: 'active', archive: 'archived' },
  scheduled: { unschedule: 'draft', activate: 'active', end: 'ended' },
  active: { pause: 'paused', end: 'ended' },
  paused: { resume: 'active', end: 'ended' },
  ended: { archive: 'archived' },
  archived: {},
});

/** Statuses whose settings may change (the brief: draft or paused; scheduled after unscheduling). */
export const EDITABLE_STATUSES: readonly CampaignStatus[] = ['draft', 'paused'];

/** Statuses that hold an `active_campaigns` plan slot (a scheduled campaign keeps its slot). */
export const SLOT_HOLDING_STATUSES: readonly CampaignStatus[] = ['scheduled', 'active'];

/** Events that move a campaign into a slot-holding status. */
export const SLOT_TAKING_EVENTS: readonly CampaignEvent[] = ['schedule', 'activate', 'resume'];
