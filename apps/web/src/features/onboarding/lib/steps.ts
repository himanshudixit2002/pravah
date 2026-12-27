import { REQUIRED_ONBOARDING_STEP_KEYS } from '@pravah/organizations';

/**
 * The wizard, in order. Every organizations checklist step appears here (same keys), plus the plan
 * choice before the organization exists, the sample-data option and the finish screen.
 */
export const WIZARD_STEP_KEYS = [
  'plan',
  'business_type',
  'profile',
  'branding',
  'tax_details',
  'address',
  'opening_hours',
  'payout_details',
  'first_product',
  'first_invoice',
  'first_campaign',
  'sample_data',
  'finish',
] as const;
export type WizardStepKey = (typeof WIZARD_STEP_KEYS)[number];

/** Before the organization exists; submitting `profile` creates it. */
export const SETUP_STEP_KEYS = ['plan', 'business_type', 'profile'] as const;

/**
 * Steps the owning module's dashboard page completes (sales invoices, rewards campaigns, payments
 * payouts). The wizard explains them and links there (SHELL_REQUESTS item 19.6).
 */
export const DASHBOARD_LINK_STEPS = {
  payout_details: 'settings',
  first_invoice: 'sales/invoices/new',
  first_campaign: 'campaigns/new',
} as const;
export type DashboardLinkStep = keyof typeof DASHBOARD_LINK_STEPS;

export type Phase = 'setup' | 'organization';
export type StepStatus = 'done' | 'todo' | 'later';

export interface StepState {
  readonly key: WizardStepKey;
  readonly status: StepStatus;
  readonly required: boolean;
}

/** The slice of the organizations checklist DTO the wizard reads. */
export interface ChecklistSnapshot {
  readonly steps: readonly { readonly key: string; readonly completedAt: string | null }[];
}

export function isWizardStepKey(value: unknown): value is WizardStepKey {
  return typeof value === 'string' && (WIZARD_STEP_KEYS as readonly string[]).includes(value);
}

export function isSetupStep(key: WizardStepKey): boolean {
  return (SETUP_STEP_KEYS as readonly string[]).includes(key);
}

export function isDashboardLinkStep(key: WizardStepKey): key is DashboardLinkStep {
  return key in DASHBOARD_LINK_STEPS;
}

export function isRequiredStep(key: WizardStepKey): boolean {
  return REQUIRED_ONBOARDING_STEP_KEYS.includes(key);
}

export function nextStepKey(key: WizardStepKey): WizardStepKey | null {
  const index = WIZARD_STEP_KEYS.indexOf(key);
  return WIZARD_STEP_KEYS[index + 1] ?? null;
}

export function previousStepKey(key: WizardStepKey): WizardStepKey | null {
  const index = WIZARD_STEP_KEYS.indexOf(key);
  return index > 0 ? (WIZARD_STEP_KEYS[index - 1] ?? null) : null;
}

/** Steps a visitor may open in this phase: only the set-up steps before the organization exists. */
export function isReachable(key: WizardStepKey, phase: Phase): boolean {
  return phase === 'organization' || isSetupStep(key);
}

/** Where every step stands, from the organization's checklist (null before it exists). */
export function stepStates(input: {
  readonly checklist: ChecklistSnapshot | null;
  readonly sampleDataLoaded: boolean;
}): StepState[] {
  const completed = new Set(
    (input.checklist?.steps ?? []).filter((s) => s.completedAt !== null).map((s) => s.key),
  );
  return WIZARD_STEP_KEYS.map((key) => {
    let status: StepStatus;
    if (key === 'plan') status = input.checklist ? 'done' : 'todo';
    else if (key === 'sample_data') status = input.sampleDataLoaded ? 'done' : 'todo';
    else if (key === 'finish') status = 'todo';
    else if (completed.has(key)) status = 'done';
    else status = isDashboardLinkStep(key) ? 'later' : 'todo';
    return { key, status, required: isRequiredStep(key) };
  });
}

/**
 * Where the wizard resumes without an explicit `?step=`: the plan first before the organization
 * exists; afterwards the first unfinished required step, then the first unfinished optional form
 * step (sample data is a one-off offer, never a resume point), else the finish screen.
 */
export function resumeStepKey(states: readonly StepState[], phase: Phase): WizardStepKey {
  if (phase === 'setup') return 'plan';
  const open = states.filter(
    (s) =>
      s.status === 'todo' && !isSetupStep(s.key) && s.key !== 'sample_data' && s.key !== 'finish',
  );
  return (open.find((s) => s.required) ?? open[0])?.key ?? 'finish';
}

/** Required steps still open; the organization activates once this is empty. */
export function requiredRemaining(states: readonly StepState[]): WizardStepKey[] {
  return states.filter((s) => s.required && s.status !== 'done').map((s) => s.key);
}
