import { describeContract } from '@pravah/testing';
import {
  helpfulVoteRepositoryContract,
  readSideContract,
  replyRepositoryContract,
  reviewRepositoryContract,
  type ReviewsAdapterBundle,
} from '../__contracts__';
import { createReviewsTestKit } from '../test-kit';

/** The in-memory adapters over one store, seeded with the subject, reviewers and customers. */
function bundle(): ReviewsAdapterBundle {
  const kit = createReviewsTestKit();
  const business = kit.seedBusiness();
  const otherSubject = kit.seedProduct(business.organizationId);
  return {
    ...kit.deps,
    organizationId: business.organizationId,
    subject: { subjectType: 'business', subjectId: business.organizationId },
    otherSubject: { subjectType: 'product', subjectId: otherSubject },
    author: kit.newReviewer('Priya Mehta'),
    otherAuthor: kit.newReviewer('Rahul Sharma'),
    manager: business.ownerId,
    survivor: kit.linkCustomer(business.organizationId, null),
    loser: kit.linkCustomer(business.organizationId, null),
    now: kit.clock.now(),
  };
}

describeContract('ReviewRepository', bundle, reviewRepositoryContract, 'in-memory');
describeContract('ReplyRepository', bundle, replyRepositoryContract, 'in-memory');
describeContract('HelpfulVoteRepository', bundle, helpfulVoteRepositoryContract, 'in-memory');
describeContract('Read side', bundle, readSideContract, 'in-memory');
