import { CommonErrors, err, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { FIXTURE } from '../../domain/testing/fixtures';
import { createReviewsTestKit } from '../test-kit';
import { CustomersLinkLookup, type LinkedBusinessesSource } from './customers-link-lookup';
import { PlatformAdminReviewReporter, type ReportContentPort } from './platform-admin-reporter';
import { SalesReviewerInvoiceLookup, type VerifyPurchaseSource } from './sales-invoice-lookup';

describe('CustomersLinkLookup', () => {
  it('answers with the earliest linked customer record at the business, for the caller only', async () => {
    const kit = createReviewsTestKit();
    const ctx = kit.customerContext(FIXTURE.author);
    const source: LinkedBusinessesSource = {
      execute: () =>
        Promise.resolve(
          ok([
            {
              organizationId: FIXTURE.orgB,
              organizationSlug: 'b',
              organizationName: 'B',
              customerId: FIXTURE.invoice,
              linkedAt: '2026-01-01T00:00:00.000Z',
            },
            {
              organizationId: FIXTURE.orgA,
              organizationSlug: 'a',
              organizationName: 'A',
              customerId: FIXTURE.photo2,
              linkedAt: '2026-03-01T00:00:00.000Z',
            },
            {
              organizationId: FIXTURE.orgA,
              organizationSlug: 'a',
              organizationName: 'A',
              customerId: FIXTURE.customer,
              linkedAt: '2026-02-01T00:00:00.000Z',
            },
          ]),
        ),
    };
    const lookup = new CustomersLinkLookup(source);
    expect(await lookup.linkedCustomerId(FIXTURE.orgA, FIXTURE.author, ctx)).toEqual({
      ok: true,
      value: FIXTURE.customer,
    });
    expect(await lookup.linkedCustomerId(FIXTURE.orgA, FIXTURE.other, ctx)).toEqual({
      ok: true,
      value: null,
    });
    const failing = new CustomersLinkLookup({
      execute: () => Promise.resolve(err(CommonErrors.Unexpected())),
    });
    const failed = await failing.linkedCustomerId(FIXTURE.orgA, FIXTURE.author, ctx);
    expect(!failed.ok && failed.error.code).toBe('UNEXPECTED');
  });
});

describe('PlatformAdminReviewReporter', () => {
  it('files a review report as a platform-admin moderation case', async () => {
    const kit = createReviewsTestKit();
    const sent: Parameters<ReportContentPort['execute']>[0][] = [];
    const port: ReportContentPort = {
      execute: (input) => {
        sent.push(input);
        return Promise.resolve(
          ok({
            id: FIXTURE.invoice,
            subjectType: 'review',
            subjectId: FIXTURE.review1,
            organizationId: FIXTURE.orgA,
            reporterUserId: FIXTURE.other,
            reason: 'spam',
            details: null,
            status: 'open',
            decision: null,
            decisionNote: null,
            decidedBy: null,
            decidedAt: null,
            createdAt: FIXTURE.postedAt.toISOString(),
            openReportsForSubject: 1,
          }),
        );
      },
    };
    const reporter = new PlatformAdminReviewReporter(port);
    const filed = await reporter.report(
      { reviewId: FIXTURE.review1, organizationId: FIXTURE.orgA, reason: 'spam', details: null },
      kit.customerContext(FIXTURE.other),
    );
    expect(filed).toEqual({ ok: true, value: { caseId: FIXTURE.invoice } });
    expect(sent).toEqual([
      {
        subjectType: 'review',
        subjectId: FIXTURE.review1,
        organizationId: FIXTURE.orgA,
        reason: 'spam',
        details: null,
      },
    ]);
    const limited = new PlatformAdminReviewReporter({
      execute: () =>
        Promise.resolve(err(CommonErrors.LimitExceeded({ code: 'ADMIN_REPORT_RATE_LIMITED' }))),
    });
    const refused = await limited.report(
      { reviewId: FIXTURE.review1, organizationId: FIXTURE.orgA, reason: 'spam', details: null },
      kit.customerContext(FIXTURE.other),
    );
    expect(!refused.ok && refused.error.code).toBe('LIMIT_EXCEEDED');
  });
});

describe('SalesReviewerInvoiceLookup', () => {
  it("maps sales' verified purchase and leaves the product lines to SQL", async () => {
    const kit = createReviewsTestKit();
    const ctx = kit.customerContext(FIXTURE.author);
    const issuedAt = new Date('2026-03-30T10:00:00.000Z');
    const asked: unknown[] = [];
    const source: VerifyPurchaseSource = {
      execute: (input) => {
        asked.push(input);
        return Promise.resolve(
          ok(
            input.invoiceId === FIXTURE.invoice
              ? {
                  invoiceId: FIXTURE.invoice.toUpperCase(),
                  organizationId: FIXTURE.orgA,
                  customerId: FIXTURE.customer,
                  status: 'paid',
                  issuedAt,
                }
              : null,
          ),
        );
      },
    };
    const lookup = new SalesReviewerInvoiceLookup(source);
    const query = {
      organizationId: FIXTURE.orgA,
      invoiceId: FIXTURE.invoice,
      reviewerId: FIXTURE.author,
    };
    expect(await lookup.find(query, ctx)).toEqual({
      ok: true,
      value: {
        invoiceId: FIXTURE.invoice,
        organizationId: FIXTURE.orgA,
        customerId: FIXTURE.customer,
        status: 'paid',
        isProforma: false,
        issuedAt,
        productIds: null,
      },
    });
    expect(asked).toEqual([{ organizationId: FIXTURE.orgA, invoiceId: FIXTURE.invoice }]);
    expect(await lookup.find({ ...query, invoiceId: FIXTURE.photo1 }, ctx)).toEqual({
      ok: true,
      value: null,
    });
    expect(await lookup.find({ ...query, reviewerId: FIXTURE.other }, ctx)).toEqual({
      ok: true,
      value: null,
    });
    expect(asked).toHaveLength(2);
  });
});
