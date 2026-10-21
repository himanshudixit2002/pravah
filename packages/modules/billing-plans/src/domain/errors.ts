import { defineError } from '@pravah/kernel';

/**
 * Billing errors with stable codes. SQL functions raise `'<CODE>: message'` with the same codes, so the
 * Supabase adapters map database failures onto these factories (see infrastructure/supabase/errors.ts).
 */
export const BillingErrors = {
  PlanNotFound: defineError('BILLING_PLAN_NOT_FOUND', 'That plan does not exist'),
  PlanNotPublic: defineError('BILLING_PLAN_NOT_PUBLIC', 'That plan is not available for sign-up'),
  PlanExists: defineError('BILLING_PLAN_EXISTS', 'A plan with that code already exists'),
  InvalidPlan: defineError('BILLING_INVALID_PLAN', 'The plan definition is invalid'),
  SubscriptionNotFound: defineError(
    'BILLING_SUBSCRIPTION_NOT_FOUND',
    'This organization has no subscription yet',
  ),
  SubscriptionExists: defineError(
    'BILLING_SUBSCRIPTION_EXISTS',
    'This organization already has an active subscription; change the plan instead',
  ),
  SamePlan: defineError('BILLING_SAME_PLAN', 'You are already on that plan'),
  SubscriptionPastDue: defineError(
    'BILLING_SUBSCRIPTION_PAST_DUE',
    'Settle the outstanding invoice before changing plans',
  ),
  TrialNotAvailable: defineError('BILLING_TRIAL_NOT_AVAILABLE', 'That plan has no free trial'),
  TrialPlanNotHigher: defineError(
    'BILLING_TRIAL_PLAN_NOT_HIGHER',
    'A trial must be of the chosen plan or a higher tier',
  ),
  InvoiceNotFound: defineError('BILLING_INVOICE_NOT_FOUND', 'Platform invoice not found'),
  InvoiceAlreadyPaid: defineError(
    'BILLING_INVOICE_ALREADY_PAID',
    'This platform invoice was already paid',
  ),
  PaymentAmountMismatch: defineError(
    'BILLING_PAYMENT_AMOUNT_MISMATCH',
    'The payment does not cover the invoice total',
  ),
  NothingToRenew: defineError('BILLING_NOTHING_TO_RENEW', 'This subscription is not due yet'),
} as const;

export type BillingErrorCode = (typeof BillingErrors)[keyof typeof BillingErrors]['code'];

/** Every code a SQL function may raise, for the adapter's `CODE: message` parser. */
export const BILLING_ERROR_CODES: readonly BillingErrorCode[] = Object.values(BillingErrors).map(
  (factory) => factory.code,
);
