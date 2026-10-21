import { defineStateMachine } from './state-machine';

export const ORGANIZATION_STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export const ORGANIZATION_EVENTS = ['activate', 'suspend', 'reactivate', 'close'] as const;
export type OrganizationEvent = (typeof ORGANIZATION_EVENTS)[number];

/**
 * onboarding -> active (wizard complete) -> suspended (platform admin) -> active again; any state can
 * close (after the data export). `closed` is terminal.
 */
export const organizationStatusMachine = defineStateMachine<OrganizationStatus, OrganizationEvent>({
  onboarding: { activate: 'active', close: 'closed' },
  active: { suspend: 'suspended', close: 'closed' },
  suspended: { reactivate: 'active', close: 'closed' },
  closed: {},
});
