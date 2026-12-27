import { RatingAggregateChanged, type EventPublisher } from '@pravah/events';
import { type Clock, type IdGenerator } from '@pravah/kernel';
import { averageOf, recompute, type RatingAggregate } from '../../domain/rating-aggregate';
import { type ReplyProps } from '../../domain/reply';
import { type ReviewProps } from '../../domain/review';
import { type HelpfulVote } from '../../domain/review-view';
import { subjectKey, type SubjectRef } from '../../domain/types';

export interface BusinessRecord {
  readonly organizationId: string;
  /** Only active businesses are public and can take reviews. */
  active: boolean;
  readonly members: Set<string>;
}

export interface ProductRecord {
  readonly productId: string;
  readonly organizationId: string;
  /** False for draft and archived products. */
  active: boolean;
}

export interface InvoiceRecord {
  readonly invoiceId: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly status: string;
  readonly isProforma: boolean;
  readonly issuedAt: Date | null;
  readonly productIds: readonly string[];
}

export interface CustomerRecord {
  readonly customerId: string;
  readonly organizationId: string;
  /** The platform user the record is linked to, once they verified their contact. */
  userId: string | null;
}

export interface PhotoRecord {
  readonly fileId: string;
  readonly ownerId: string;
  readonly visibility: 'public' | 'private';
  readonly ready: boolean;
}

export interface ReviewerProfile {
  readonly displayName: string;
  readonly deleted: boolean;
}

export interface FiledReportRecord {
  readonly caseId: string;
  readonly reviewId: string;
  readonly organizationId: string;
  readonly reporterUserId: string;
  readonly reason: string;
  readonly details: string | null;
  readonly createdAt: Date;
}

/**
 * The tables of this context plus the facts it reads from other modules (subjects, invoices,
 * customer links, photos, profiles), held in memory. `refreshAggregate` mirrors the
 * `reviews_refresh_aggregate` trigger: it recomputes the subject's rating from its visible reviews
 * and publishes `RatingAggregateChanged`, as the trigger appends it to the outbox.
 */
export class InMemoryReviewsStore {
  readonly reviews = new Map<string, ReviewProps>();
  readonly replies = new Map<string, ReplyProps>();
  readonly votes = new Map<string, HelpfulVote>();
  readonly aggregates = new Map<string, RatingAggregate>();
  readonly businesses = new Map<string, BusinessRecord>();
  readonly products = new Map<string, ProductRecord>();
  readonly invoices = new Map<string, InvoiceRecord>();
  readonly customers = new Map<string, CustomerRecord>();
  readonly photos = new Map<string, PhotoRecord>();
  readonly reviewers = new Map<string, ReviewerProfile>();
  readonly reports: FiledReportRecord[] = [];

  constructor(
    readonly ids: IdGenerator,
    readonly clock: Clock,
    private readonly publisher: EventPublisher,
  ) {}

  addBusiness(organizationId: string, options: { active?: boolean } = {}): BusinessRecord {
    const record: BusinessRecord = {
      organizationId,
      active: options.active ?? true,
      members: new Set(),
    };
    this.businesses.set(organizationId, record);
    return record;
  }

  addMember(organizationId: string, userId: string): void {
    const business = this.businesses.get(organizationId) ?? this.addBusiness(organizationId);
    business.members.add(userId);
  }

  addProduct(organizationId: string, productId: string, options: { active?: boolean } = {}): void {
    if (!this.businesses.has(organizationId)) this.addBusiness(organizationId);
    this.products.set(productId.toLowerCase(), {
      productId: productId.toLowerCase(),
      organizationId,
      active: options.active ?? true,
    });
  }

  registerReviewer(userId: string, displayName: string, options: { deleted?: boolean } = {}): void {
    this.reviewers.set(userId, { displayName, deleted: options.deleted ?? false });
  }

  addCustomer(organizationId: string, customerId: string, userId: string | null = null): void {
    this.customers.set(customerId, { customerId, organizationId, userId });
  }

  addInvoice(invoice: InvoiceRecord): void {
    this.invoices.set(invoice.invoiceId.toLowerCase(), invoice);
  }

  addPhoto(
    fileId: string,
    ownerId: string,
    options: { visibility?: 'public' | 'private'; ready?: boolean } = {},
  ): void {
    this.photos.set(fileId.toLowerCase(), {
      fileId: fileId.toLowerCase(),
      ownerId,
      visibility: options.visibility ?? 'public',
      ready: options.ready ?? true,
    });
  }

  voteKey(reviewId: string, userId: string): string {
    return `${reviewId}:${userId}`;
  }

  /** The `reviews_refresh_aggregate` trigger: recompute, store, announce when the rating changed. */
  async refreshAggregate(subject: SubjectRef, organizationId: string): Promise<void> {
    const key = subjectKey(subject);
    const ratings = [...this.reviews.values()]
      .filter((r) => subjectKey(r) === key && r.status === 'visible')
      .map((r) => r.rating);
    const summary = recompute(ratings);
    const previous = this.aggregates.get(key);
    const unchanged =
      previous?.count === summary.count &&
      previous.averageHundredths === summary.averageHundredths &&
      JSON.stringify(previous.histogram) === JSON.stringify(summary.histogram);
    if (unchanged) return;
    const now = this.clock.now();
    const aggregate: RatingAggregate = {
      subjectType: subject.subjectType,
      subjectId: subject.subjectId.toLowerCase(),
      organizationId,
      ...summary,
      updatedAt: now,
    };
    this.aggregates.set(key, aggregate);
    await this.publisher.publish([
      RatingAggregateChanged.create(
        {
          organizationId,
          subjectType: aggregate.subjectType,
          subjectId: aggregate.subjectId,
          count: aggregate.count,
          average: averageOf(aggregate),
          histogram: {
            '1': aggregate.histogram[1],
            '2': aggregate.histogram[2],
            '3': aggregate.histogram[3],
            '4': aggregate.histogram[4],
            '5': aggregate.histogram[5],
          },
          changedAt: now.toISOString(),
        },
        { id: this.ids.next(), occurredAt: now, organizationId },
      ),
    ]);
  }
}
