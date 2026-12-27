import { type SubscriptionViewDto, type UsageSummaryDto } from '@pravah/billing-plans';
import { type OnboardingChecklistDto } from '@pravah/organizations';
import { unsafeLocalDate } from '@pravah/reporting';
import { describe, expect, it } from 'vitest';
import { homeTasks } from './home-tasks';

const NOW = new Date('2026-10-26T06:30:00.000Z');

const usage = (meters: UsageSummaryDto['meters']): UsageSummaryDto => ({
  planCode: 'growth',
  effectivePlanCode: 'growth',
  status: 'active',
  meters,
  asOf: NOW.toISOString(),
});

const subscription = (
  patch: Partial<SubscriptionViewDto['subscription']>,
): SubscriptionViewDto =>
  ({
    subscription: {
      id: '00000000-0000-4000-8000-000000000001',
      organizationId: '00000000-0000-4000-8000-000000000002',
      planCode: 'growth',
      status: 'active',
      billingCycle: 'month',
      currentPeriodStart: '2026-10-01T00:00:00.000Z',
      currentPeriodEnd: '2026-11-01T00:00:00.000Z',
      trialEndsAt: null,
      scheduledPlanCode: null,
      scheduledAt: null,
      cancelAtPeriodEnd: false,
      graceUntil: null,
      overrideReason: null,
      version: 1,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...patch,
    },
    plan: {
      code: 'growth',
      name: 'Growth',
      description: null,
      priceMonth: { amount: '99900', currency: 'INR' },
      priceYear: { amount: '999000', currency: 'INR' },
      trialDays: 0,
      features: [],
      limits: {},
      isPublic: true,
      sortOrder: 2,
      version: 1,
    },
    scheduledPlan: null,
    effectivePlanCode: 'growth',
  }) satisfies SubscriptionViewDto;

const checklist = (requiredRemaining: string[]): OnboardingChecklistDto => ({
  steps: [],
  isComplete: requiredRemaining.length === 0,
  progress: { completed: 3, total: 10, percent: 30, requiredRemaining },
});

describe('homeTasks', () => {
  it('orders payment problems, limits, trial end, setup and invitations', () => {
    expect(
      homeTasks({
        now: NOW,
        usage: usage([
          { key: 'staff', limit: 10, used: 10, remaining: 0, percentUsed: 100, exhausted: true },
          { key: 'products', limit: 50, used: 45, remaining: 5, percentUsed: 90, exhausted: false },
          { key: 'locations', limit: 3, used: 1, remaining: 2, percentUsed: 33, exhausted: false },
          { key: 'invoices_per_month', limit: null, used: 900, remaining: null, percentUsed: null, exhausted: false },
        ]),
        subscription: subscription({ status: 'past_due', graceUntil: '2026-11-02T00:00:00.000Z' }),
        checklist: checklist(['address']),
        pendingInvites: 2,
        operations: {
          tasks: [
            { kind: 'orders_to_confirm', count: 3 },
            { kind: 'claims_to_review', count: 0 },
          ],
          alerts: [
            { kind: 'unusual_refund_rate', severity: 'warning', day: unsafeLocalDate('2026-10-25'), metrics: {} },
            { kind: 'stock_out', severity: 'critical', day: unsafeLocalDate('2026-10-25'), metrics: {} },
          ],
        },
      }),
    ).toEqual([
      { kind: 'payment_failed', graceUntil: '2026-11-02T00:00:00.000Z' },
      { kind: 'insight', insight: 'stock_out', severity: 'critical', day: '2026-10-25' },
      { kind: 'operation', task: 'orders_to_confirm', count: 3 },
      { kind: 'limit_reached', limit: 'staff' },
      { kind: 'limit_near', limit: 'products', remaining: 5 },
      { kind: 'insight', insight: 'unusual_refund_rate', severity: 'warning', day: '2026-10-25' },
      { kind: 'onboarding_required', remaining: 1 },
      { kind: 'pending_invites', count: 2 },
    ]);
  });

  it('warns about a trial only in its last week', () => {
    const ending = subscription({ status: 'trialing', trialEndsAt: '2026-10-30T00:00:00.000Z' });
    const later = subscription({ status: 'trialing', trialEndsAt: '2026-11-20T00:00:00.000Z' });
    const base = { now: NOW, usage: null, checklist: null, pendingInvites: null, operations: null };
    expect(homeTasks({ ...base, subscription: ending })).toEqual([
      { kind: 'trial_ending', endsAt: '2026-10-30T00:00:00.000Z' },
    ]);
    expect(homeTasks({ ...base, subscription: later })).toEqual([]);
  });
});
