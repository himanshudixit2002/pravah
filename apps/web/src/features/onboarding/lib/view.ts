import { type PlanDto } from '@pravah/billing-plans';
import { type Address, type OpeningHours } from '@pravah/organizations';
import { type Phase, type StepState, type WizardStepKey } from './steps';

/**
 * What the server hands the wizard (plain data, it crosses into a client component). The server
 * decides the current step and loads only what the steps need.
 */
export interface WizardOrganization {
  readonly slug: string;
  readonly displayName: string;
  readonly legalName: string;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly logoFileId: string | null;
  /** Public URL of the current logo, when there is one. */
  readonly logoUrl: string | null;
  readonly brandColor: string | null;
  readonly version: number;
  /** All required steps are done (`onboarding → active`). */
  readonly active: boolean;
}

export interface WizardBranch {
  readonly address: Address;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly openingHours: OpeningHours;
}

export interface WizardTax {
  readonly gstin: string | null;
  readonly pan: string | null;
}

export interface WizardSubscription {
  readonly planName: string;
  /** ISO time the trial ends, when the subscription is trialling. */
  readonly trialEndsAt: string | null;
}

export interface WizardView {
  readonly phase: Phase;
  readonly current: WizardStepKey;
  readonly states: readonly StepState[];
  /** The organizations checklist's own percentage (0 before the organization exists). */
  readonly percent: number;
  readonly plans: readonly PlanDto[];
  /** `?plan=` from a pricing link, when it names a public plan. */
  readonly preselectedPlan: string | null;
  readonly organization: WizardOrganization | null;
  readonly branch: WizardBranch | null;
  readonly tax: WizardTax | null;
  readonly subscription: WizardSubscription | null;
  readonly sampleDataLoaded: boolean;
}

/** `/onboarding?org=…&step=…`: the URL of a step (the organization once it exists). */
export function stepHref(step: WizardStepKey, orgSlug: string | null): string {
  const params = new URLSearchParams();
  if (orgSlug) params.set('org', orgSlug);
  params.set('step', step);
  return `/onboarding?${params.toString()}`;
}
