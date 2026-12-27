import { type EventPublisher } from '@pravah/events';
import { type IdGenerator } from '@pravah/kernel';
import {
  type CustomerLinkLookup,
  type HelpfulVoteRepository,
  type RatingAggregateRepository,
  type ReplyRepository,
  type ReviewPhotoVerifier,
  type ReviewReadModel,
  type ReviewReporter,
  type ReviewRepository,
  type ReviewSubjectDirectory,
  type ReviewerInvoiceLookup,
} from '../domain/ports';

/**
 * Everything the use cases of this context need. Composition roots build it once with either the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 *
 * `publisher`: in production every event-producing write is a SQL function that appends to the
 * outbox in its own transaction (`reviews_post` appends `ReviewPosted`, the aggregate trigger
 * appends `RatingAggregateChanged`), so the Supabase composition injects `outboxAppendedBySql`.
 * Tests and demos inject the `InMemoryEventBus`.
 */
export interface ReviewsDeps {
  readonly reviews: ReviewRepository;
  readonly replies: ReplyRepository;
  readonly votes: HelpfulVoteRepository;
  readonly aggregates: RatingAggregateRepository;
  readonly readModel: ReviewReadModel;
  readonly subjects: ReviewSubjectDirectory;
  readonly invoices: ReviewerInvoiceLookup;
  readonly customerLinks: CustomerLinkLookup;
  readonly photos: ReviewPhotoVerifier;
  readonly reporter: ReviewReporter;
  readonly publisher: EventPublisher;
  readonly ids: IdGenerator;
}
