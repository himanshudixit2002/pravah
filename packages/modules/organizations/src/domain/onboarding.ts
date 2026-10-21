import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { OrganizationErrors } from './errors';

export interface OnboardingStepDefinition {
  readonly key: string;
  readonly title: string;
  /** Required steps gate the `onboarding -> active` transition. */
  readonly required: boolean;
}

/** The wizard, in order (SPEC: Business onboarding). */
export const ONBOARDING_STEPS: readonly OnboardingStepDefinition[] = [
  { key: 'business_type', title: 'Business type and category', required: true },
  { key: 'profile', title: 'Profile', required: true },
  { key: 'branding', title: 'Logo and brand colour', required: false },
  { key: 'tax_details', title: 'GSTIN and PAN', required: false },
  { key: 'address', title: 'Address and map pin', required: true },
  { key: 'opening_hours', title: 'Opening hours', required: false },
  { key: 'payout_details', title: 'Payout bank details', required: false },
  { key: 'first_product', title: 'First product', required: false },
  { key: 'first_invoice', title: 'First invoice', required: false },
  { key: 'first_campaign', title: 'First campaign', required: false },
];

export const ONBOARDING_STEP_KEYS: readonly string[] = ONBOARDING_STEPS.map((s) => s.key);
export const REQUIRED_ONBOARDING_STEP_KEYS: readonly string[] = ONBOARDING_STEPS.filter(
  (s) => s.required,
).map((s) => s.key);

export function isOnboardingStepKey(key: string): boolean {
  return ONBOARDING_STEP_KEYS.includes(key);
}

export interface OnboardingStep extends OnboardingStepDefinition {
  readonly completedAt: Date | null;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface OnboardingProgress {
  readonly completed: number;
  readonly total: number;
  readonly percent: number;
  readonly requiredRemaining: readonly string[];
}

/** Value object: which wizard steps are done. */
export class OnboardingChecklist {
  private constructor(readonly steps: readonly OnboardingStep[]) {}

  static fresh(): OnboardingChecklist {
    return new OnboardingChecklist(
      ONBOARDING_STEPS.map((s) => ({ ...s, completedAt: null, data: {} })),
    );
  }

  /** From persisted rows; unknown keys are ignored, missing steps are treated as not done. */
  static rehydrate(
    rows: readonly {
      key: string;
      completedAt: Date | null;
      data: Readonly<Record<string, unknown>>;
    }[],
  ): OnboardingChecklist {
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return new OnboardingChecklist(
      ONBOARDING_STEPS.map((s) => {
        const row = byKey.get(s.key);
        return { ...s, completedAt: row?.completedAt ?? null, data: row?.data ?? {} };
      }),
    );
  }

  step(key: string): OnboardingStep | undefined {
    return this.steps.find((s) => s.key === key);
  }

  get isComplete(): boolean {
    return this.steps.every((s) => !s.required || s.completedAt !== null);
  }

  get progress(): OnboardingProgress {
    const completed = this.steps.filter((s) => s.completedAt !== null).length;
    return {
      completed,
      total: this.steps.length,
      percent: Math.round((completed / this.steps.length) * 100),
      requiredRemaining: this.steps
        .filter((s) => s.required && s.completedAt === null)
        .map((s) => s.key),
    };
  }

  complete(
    key: string,
    at: Date,
    data: Readonly<Record<string, unknown>> = {},
  ): Result<OnboardingChecklist, DomainError> {
    if (!isOnboardingStepKey(key))
      return err(OrganizationErrors.OnboardingStepUnknown({ step: key }));
    return ok(
      new OnboardingChecklist(
        this.steps.map((s) =>
          s.key === key ? { ...s, completedAt: s.completedAt ?? at, data } : s,
        ),
      ),
    );
  }
}
