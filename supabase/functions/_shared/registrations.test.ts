import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EventDispatcher, InMemoryProcessedEventStore, isEventName } from '@pravah/events';
import { asId, createActorContext } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import denoJson from '../deno.json' with { type: 'json' };
import { testServices } from './__tests__/services';
import { allHandlers, allJobs, createJobRegistry } from './events';
import { MODULE_REGISTRATIONS } from './modules/registrations';

const EXPECTED_HANDLERS = [
  'accounting.onCreditNoteIssued',
  'accounting.onExpenseRecorded',
  'accounting.onGoodsReceived',
  'accounting.onInventoryIssued',
  'accounting.onInvoiceIssued',
  'accounting.onInvoicePaymentRecorded',
  'accounting.onInvoiceVoided',
  'accounting.onOrganizationCreated',
  'accounting.onPaymentCaptured',
  'accounting.onPaymentRefunded',
  'accounting.onPointsEarned',
  'accounting.onPointsExpired',
  'accounting.onPointsRedeemed',
  'accounting.onPrizeFulfilled',
  'accounting.onVendorBillPaid',
  'accounting.onVendorBillRecorded',
  'accounting.onVoucherRedeemed',
  'audit.onClaimApproved',
  'audit.onClaimRejected',
  'audit.onDrawCompleted',
  'audit.onInvoiceVoided',
  'audit.onMemberRemoved',
  'audit.onOrganizationSuspended',
  'audit.onPeriodLocked',
  'audit.onReviewModerated',
  'audit.onSubscriptionChanged',
  'audit.onVerificationDecided',
  'billing-plans.ensure-subscription',
  'billing-plans.invalidate-entitlements',
  'billing-plans.record-platform-payment',
  'billing-plans.start-dunning',
  'customers.stats.credit_note_issued',
  'customers.stats.invoice_issued',
  'customers.stats.invoice_paid',
  'customers.stats.invoice_payment_recorded',
  'customers.stats.invoice_voided',
  'inventory.onCreditNoteIssued',
  'inventory.onGoodsReceived',
  'inventory.onInvoiceIssued',
  'inventory.onInvoiceVoided',
  'inventory.onOrderPlaced',
  'inventory.onOrderStatusChanged',
  'inventory.onPrizeFulfilled',
  'marketplace.branchCreated',
  'marketplace.campaignActivated',
  'marketplace.campaignEnded',
  'marketplace.campaignPaused',
  'marketplace.customerMerged',
  'marketplace.organizationCreated',
  'marketplace.organizationReactivated',
  'marketplace.organizationSuspended',
  'marketplace.organizationVerified',
  'marketplace.productPublished',
  'marketplace.productUnpublished',
  'marketplace.productUpdated',
  'marketplace.ratingAggregateChanged',
  'marketplace.rewardGranted',
  'marketplace.subscriptionChanged',
  'marketplace.verificationDecided',
  'marketplace.winnerAnnounced',
  'notifications.announcement-published',
  'notifications.claim-approved',
  'notifications.claim-rejected',
  'notifications.claim-submitted',
  'notifications.draw-completed',
  'notifications.draw-scheduled',
  'notifications.invoice-issued',
  'notifications.invoice-overdue',
  'notifications.invoice-payment-recorded',
  'notifications.member-invited',
  'notifications.new-login-detected',
  'notifications.order-status-changed',
  'notifications.plan-limit-reached',
  'notifications.stock-low',
  'notifications.voucher-expired',
  'notifications.voucher-issued',
  'notifications.voucher-redeemed',
  'notifications.voucher-revoked',
  'notifications.winner-announced',
  'organizations.applyVerificationDecision',
  'organizations.markVerified',
  'organizations.syncPlanCode',
  'platform-admin.foldMergedCustomers',
  'reporting.onCampaignActivated',
  'reporting.onCampaignEnded',
  'reporting.onCampaignPaused',
  'reporting.onClaimApproved',
  'reporting.onClaimRejected',
  'reporting.onClaimSubmitted',
  'reporting.onCouponRedeemed',
  'reporting.onCreditNoteIssued',
  'reporting.onCustomerCreated',
  'reporting.onDrawCompleted',
  'reporting.onDrawScheduled',
  'reporting.onExpenseRecorded',
  'reporting.onGoodsReceived',
  'reporting.onInventoryIssued',
  'reporting.onInvoiceIssued',
  'reporting.onInvoicePaymentRecorded',
  'reporting.onInvoiceVoided',
  'reporting.onOrderPlaced',
  'reporting.onOrderStatusChanged',
  'reporting.onOrganizationCreated',
  'reporting.onPaymentCaptured',
  'reporting.onPaymentRefunded',
  'reporting.onRewardGranted',
  'reporting.onStockAdjusted',
  'reporting.onStockLow',
  'reporting.onSubscriptionChanged',
  'reporting.onUserRegistered',
  'reporting.onVendorBillPaid',
  'reporting.onVendorBillRecorded',
  'reporting.onVoucherExpired',
  'reporting.onVoucherIssued',
  'reporting.onVoucherRedeemed',
  'reporting.onVoucherRevoked',
  'tax.credit-note-issued',
  'tax.invoice-issued',
  'tax.invoice-voided',
  'tax.vendor-bill-recorded',
];

const EXPECTED_JOBS = {
  account_deletions: 'identity-access',
  announcement_publish: 'marketplace',
  audit_retention: 'audit',
  listing_refresh: 'marketplace',
  low_stock_check: 'inventory',
  notification_digests: 'notifications',
  notification_pending: 'notifications',
  payables_reminders: 'purchasing',
  push_receipts: 'notifications',
  recurring_expenses: 'purchasing',
  recurring_journals: 'accounting',
  report_refresh: 'reporting',
  scheduled_reports: 'reporting',
  storage_cleanup: 'files',
  subscription_renewal: 'billing-plans',
};

const CRON_FIELD = String.raw`(\*|\*\/\d+|\d+(-\d+)?(,\d+)*)`;
const CRON_EXPRESSION = new RegExp(`^${CRON_FIELD}( ${CRON_FIELD}){4}$`);

describe('module registrations', () => {
  it('collect every finished module handler once, under a unique name', () => {
    const handlers = allHandlers(testServices());
    expect(handlers.map((h) => h.name).sort()).toEqual(EXPECTED_HANDLERS);
    expect(handlers.every((h) => isEventName(h.event))).toBe(true);
    expect(
      () =>
        new EventDispatcher(
          handlers,
          new InMemoryProcessedEventStore(),
          testServices().platform.logger,
        ),
    ).not.toThrow();
  });

  it('collect the scheduled jobs of the finished modules with valid cron schedules', () => {
    const jobs = allJobs(testServices());
    expect(Object.fromEntries(jobs.map((j) => [j.name, j.module]))).toEqual(EXPECTED_JOBS);
    for (const job of jobs) {
      expect(job.schedule).toMatch(CRON_EXPRESSION);
      expect(job.description.length).toBeGreaterThan(20);
    }
    expect(createJobRegistry(testServices()).names()).toEqual(Object.keys(EXPECTED_JOBS).sort());
  });

  it('run each job through its module, which refuses anything but the service role', async () => {
    const services = testServices();
    const member = createActorContext({
      actorId: asId<'UserId'>('66666666-6666-4666-8666-666666666666'),
      organizationId: asId<'OrganizationId'>('77777777-7777-4777-8777-777777777777'),
      permissions: ['product.view'],
      clock: services.platform.clock,
      logger: services.platform.logger,
    });
    for (const job of allJobs(services)) {
      const outcome = await job.run({}, member);
      expect(outcome.ok, job.name).toBe(false);
      if (!outcome.ok)
        expect(['FORBIDDEN', 'UNAUTHENTICATED'], job.name).toContain(outcome.error.code);
    }
  });

  it('name each module once and map each one in deno.json and tsconfig.json', () => {
    const modules = MODULE_REGISTRATIONS.map((r) => r.module);
    expect(new Set(modules).size).toBe(modules.length);
    const tsconfig = JSON.parse(
      readFileSync(fileURLToPath(new URL('../tsconfig.json', import.meta.url)), 'utf8'),
    ) as { compilerOptions: { paths: Record<string, string[]> } };
    const imports: Record<string, string> = denoJson.imports;
    for (const module of modules) {
      const specifier = `@pravah/${module}`;
      expect(imports[specifier], specifier).toBe(`../../packages/modules/${module}/src/index.ts`);
      expect(tsconfig.compilerOptions.paths[specifier], specifier).toEqual([imports[specifier]]);
    }
  });
});
