import { err, ok, type Result } from '@pravah/kernel';
import { isFinancialAction } from './actions';
import { AuditErrors } from './errors';

const DAY_MS = 86_400_000;

/** Three years for everyday actions, seven for anything that touches money (GST and Companies Act horizons). */
export const DEFAULT_RETENTION_DAYS = 1095;
export const DEFAULT_FINANCIAL_RETENTION_DAYS = 2555;
/** Operators may lengthen retention, never shorten it below these floors. Mirrored in `audit_purge_expired`. */
export const MIN_RETENTION_DAYS = 365;
export const MIN_FINANCIAL_RETENTION_DAYS = 2555;

export interface RetentionPolicy {
  readonly defaultDays: number;
  readonly financialDays: number;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  defaultDays: DEFAULT_RETENTION_DAYS,
  financialDays: DEFAULT_FINANCIAL_RETENTION_DAYS,
};

export interface RetentionPolicyOverrides {
  readonly defaultDays?: number | undefined;
  readonly financialDays?: number | undefined;
}

export function createRetentionPolicy(
  input: RetentionPolicyOverrides = {},
): Result<RetentionPolicy> {
  const defaultDays = input.defaultDays ?? DEFAULT_RETENTION_DAYS;
  const financialDays = input.financialDays ?? DEFAULT_FINANCIAL_RETENTION_DAYS;
  if (!Number.isInteger(defaultDays) || defaultDays < MIN_RETENTION_DAYS) {
    return err(
      AuditErrors.RetentionBelowMinimum({ field: 'defaultDays', minimum: MIN_RETENTION_DAYS }),
    );
  }
  if (!Number.isInteger(financialDays) || financialDays < MIN_FINANCIAL_RETENTION_DAYS) {
    return err(
      AuditErrors.RetentionBelowMinimum({
        field: 'financialDays',
        minimum: MIN_FINANCIAL_RETENTION_DAYS,
      }),
    );
  }
  return ok({ defaultDays, financialDays });
}

export function retentionDaysFor(policy: RetentionPolicy, action: string): number {
  return isFinancialAction(action) ? policy.financialDays : policy.defaultDays;
}

export function retainUntil(
  policy: RetentionPolicy,
  entry: { readonly action: string; readonly occurredAt: Date },
): Date {
  return new Date(entry.occurredAt.getTime() + retentionDaysFor(policy, entry.action) * DAY_MS);
}

export function isExpired(
  policy: RetentionPolicy,
  entry: { readonly action: string; readonly occurredAt: Date },
  now: Date,
): boolean {
  return retainUntil(policy, entry).getTime() < now.getTime();
}
