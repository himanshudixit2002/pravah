import {
  asId,
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import {
  type CustomerLinkLookup,
  type ReviewPhotoVerifier,
  type ReviewSubjectDirectory,
  type ReviewerInvoiceLookup,
} from '../../domain/ports';
import { type ReviewSubject } from '../../domain/review-subject';
import { type SubjectRef } from '../../domain/types';
import { type ReviewerInvoice } from '../../domain/verified-purchase';
import { type InMemoryReviewsStore } from './store';

/** Mirrors `reviews_subject_context`: active businesses, and live products of active businesses. */
export class InMemoryReviewSubjectDirectory implements ReviewSubjectDirectory {
  constructor(private readonly store: InMemoryReviewsStore) {}

  resolve(subject: SubjectRef, reviewerId: UserId): AsyncResult<ReviewSubject | null> {
    const id = subject.subjectId.toLowerCase();
    const product = subject.subjectType === 'product' ? this.store.products.get(id) : undefined;
    const organizationId = subject.subjectType === 'business' ? id : product?.organizationId;
    const business =
      organizationId === undefined ? undefined : this.store.businesses.get(organizationId);
    const subjectLive = subject.subjectType === 'business' || product?.active === true;
    if (!business?.active || !subjectLive) return Promise.resolve(ok(null));
    return Promise.resolve(
      ok({
        subjectType: subject.subjectType,
        subjectId: id,
        organizationId: asId<'OrganizationId'>(business.organizationId),
        reviewerIsMember: business.members.has(reviewerId),
      }),
    );
  }
}

/** The reviewer's invoice: the business's, and its customer record linked to the reviewer. */
export class InMemoryReviewerInvoiceLookup implements ReviewerInvoiceLookup {
  constructor(private readonly store: InMemoryReviewsStore) {}

  find(
    query: { organizationId: OrganizationId; invoiceId: string; reviewerId: UserId },
    _ctx: ActorContext,
  ): AsyncResult<ReviewerInvoice | null> {
    const invoice = this.store.invoices.get(query.invoiceId.toLowerCase());
    if (invoice?.organizationId !== query.organizationId) {
      return Promise.resolve(ok(null));
    }
    const customer = this.store.customers.get(invoice.customerId);
    if (customer?.userId !== query.reviewerId) {
      return Promise.resolve(ok(null));
    }
    return Promise.resolve(
      ok({
        invoiceId: invoice.invoiceId.toLowerCase(),
        organizationId: invoice.organizationId,
        customerId: asId<'CustomerId'>(customer.customerId),
        status: invoice.status,
        isProforma: invoice.isProforma,
        issuedAt: invoice.issuedAt,
        productIds: invoice.productIds.map((p) => p.toLowerCase()),
      }),
    );
  }
}

/** The reviewer's linked customer record at the business (the earliest registered one). */
export class InMemoryCustomerLinkLookup implements CustomerLinkLookup {
  constructor(private readonly store: InMemoryReviewsStore) {}

  linkedCustomerId(
    organizationId: OrganizationId,
    reviewerId: UserId,
    _ctx: ActorContext,
  ): AsyncResult<CustomerId | null> {
    const linked = [...this.store.customers.values()].find(
      (c) => c.organizationId === organizationId && c.userId === reviewerId,
    );
    return Promise.resolve(ok(linked === undefined ? null : asId<'CustomerId'>(linked.customerId)));
  }
}

/** Mirrors `reviews_unusable_photos`: the reviewer's own, public, finished uploads only. */
export class InMemoryReviewPhotoVerifier implements ReviewPhotoVerifier {
  constructor(private readonly store: InMemoryReviewsStore) {}

  unusable(ownerId: UserId, fileIds: readonly string[]): AsyncResult<string[]> {
    return Promise.resolve(
      ok(
        fileIds.filter((id) => {
          const photo = this.store.photos.get(id.toLowerCase());
          return photo?.ownerId !== ownerId || photo.visibility !== 'public' || !photo.ready;
        }),
      ),
    );
  }
}
