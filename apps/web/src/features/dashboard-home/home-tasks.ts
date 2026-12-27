import type { SubscriptionViewDto, UsageSummaryDto } from '@pravah/billing-plans';
import type { OnboardingChecklistDto } from '@pravah/organizations';
import type { TasksAndAlertsDto } from '@pravah/reporting';

/**
 * Dashboard home's checklist links and its tasks and alerts: reporting's operational tasks and
 * anomaly alerts, plus what the other modules know (plan usage and payment, trial end, setup
 * progress, pending invitations).
 */
export const ONBOARDING_LINKS: Readonly<Record<string, string>> = {
  business_type: 'company',
  profile: 'company',
  branding: 'settings?tab=templates',
  tax_details: 'settings?tab=tax',
  address: 'company/branches',
  opening_hours: 'company',
  payout_details: 'settings?tab=terms',
  first_product: 'products/new',
  first_invoice: 'sales/invoices/new',
  first_campaign: 'campaigns/new',
};

type ReportingTask = TasksAndAlertsDto['tasks'][number];
type ReportingAlert = TasksAndAlertsDto['alerts'][number];

export type HomeTask =
  | { readonly kind: 'operation'; readonly task: ReportingTask['kind']; readonly count: number }
  | {
      readonly kind: 'insight';
      readonly insight: ReportingAlert['kind'];
      readonly severity: ReportingAlert['severity'];
      readonly day: string;
    }
  | { readonly kind: 'limit_reached'; readonly limit: UsageSummaryDto['meters'][number]['key'] }
  | {
      readonly kind: 'limit_near';
      readonly limit: UsageSummaryDto['meters'][number]['key'];
      readonly remaining: number;
    }
  | { readonly kind: 'payment_failed'; readonly graceUntil: string | null }
  | { readonly kind: 'trial_ending'; readonly endsAt: string }
  | { readonly kind: 'pending_invites'; readonly count: number }
  | { readonly kind: 'onboarding_required'; readonly remaining: number };

const NEAR_LIMIT_PERCENT = 80;
const TRIAL_WARNING_DAYS = 7;
const DAY_MS = 86_400_000;

export interface HomeTaskInputs {
  readonly now: Date;
  readonly usage: UsageSummaryDto | null;
  readonly subscription: SubscriptionViewDto | null;
  readonly checklist: OnboardingChecklistDto | null;
  readonly pendingInvites: number | null;
  /** `null` when reporting is not readable for this member (`report.view`). */
  readonly operations: TasksAndAlertsDto | null;
}

const SEVERITY_RANK: Readonly<Record<ReportingAlert['severity'], number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Most urgent first: payment problems, critical alerts, operations waiting on the team, limits,
 * other alerts, trial end, setup, then team housekeeping. Zero counts are not tasks.
 */
export function homeTasks(input: HomeTaskInputs): HomeTask[] {
  const tasks: HomeTask[] = [];
  const subscription = input.subscription?.subscription;
  if (subscription?.status === 'past_due') {
    tasks.push({ kind: 'payment_failed', graceUntil: subscription.graceUntil });
  }
  const alerts = [...(input.operations?.alerts ?? [])].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const insight = (alert: ReportingAlert): HomeTask => ({
    kind: 'insight',
    insight: alert.kind,
    severity: alert.severity,
    day: alert.day,
  });
  for (const alert of alerts.filter((item) => item.severity === 'critical')) tasks.push(insight(alert));
  for (const task of input.operations?.tasks ?? []) {
    if (task.count > 0) tasks.push({ kind: 'operation', task: task.kind, count: task.count });
  }
  for (const meter of input.usage?.meters ?? []) {
    if (meter.exhausted) tasks.push({ kind: 'limit_reached', limit: meter.key });
    else if (meter.percentUsed !== null && meter.percentUsed >= NEAR_LIMIT_PERCENT) {
      tasks.push({ kind: 'limit_near', limit: meter.key, remaining: meter.remaining ?? 0 });
    }
  }
  for (const alert of alerts.filter((item) => item.severity !== 'critical')) tasks.push(insight(alert));
  if (subscription?.status === 'trialing' && subscription.trialEndsAt) {
    const left = new Date(subscription.trialEndsAt).getTime() - input.now.getTime();
    if (left >= 0 && left <= TRIAL_WARNING_DAYS * DAY_MS) {
      tasks.push({ kind: 'trial_ending', endsAt: subscription.trialEndsAt });
    }
  }
  const required = input.checklist?.progress.requiredRemaining.length ?? 0;
  if (required > 0) tasks.push({ kind: 'onboarding_required', remaining: required });
  if (input.pendingInvites !== null && input.pendingInvites > 0) {
    tasks.push({ kind: 'pending_invites', count: input.pendingInvites });
  }
  return tasks;
}
