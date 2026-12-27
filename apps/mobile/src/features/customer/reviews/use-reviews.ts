import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DomainFailure, unwrapAsync } from '@/lib/errors';
import { useContainer } from '@/providers/ContainerProvider';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { CustomerErrors } from '../data/errors';
import { customerKeys } from '../data/query-keys';
import {
  type OwnReview,
  type PostReviewInput,
  type RatingAggregate,
  type ReviewPage,
  type ReviewSort,
  type ReviewSubjectType,
} from '../data/reviews';
import {
  useSourceInfiniteQuery,
  useSourceQuery,
  type SourcedInfiniteQuery,
  type SourcedQuery,
} from '../data/use-source-query';
import { useViewer } from '../shared/use-viewer';

export function useSubjectReviews(
  subjectType: ReviewSubjectType,
  subjectId: string,
  sort: ReviewSort,
): SourcedInfiniteQuery<ReviewPage> {
  const { reviews } = useCustomerSources();
  const viewer = useViewer();
  return useSourceInfiniteQuery({
    source: reviews,
    queryKey: customerKeys.reviews.subject(viewer.key, subjectType, subjectId, sort),
    run: (source, cursor) =>
      unwrapAsync(source.listForSubject({ subjectType, subjectId, sort, cursor }, viewer.actor())),
    nextCursor: (page) => page.nextCursor,
    enabled: subjectId !== '',
  });
}

export function useRatingAggregate(
  subjectType: ReviewSubjectType,
  subjectId: string,
): SourcedQuery<RatingAggregate> {
  const { reviews } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: reviews,
    queryKey: customerKeys.reviews.aggregate(subjectType, subjectId),
    run: (source) => unwrapAsync(source.getAggregate({ subjectType, subjectId }, viewer.actor())),
    enabled: subjectId !== '',
  });
}

export function useMyReviews(): SourcedQuery<readonly OwnReview[]> {
  const { reviews } = useCustomerSources();
  const viewer = useViewer();
  return useSourceQuery({
    source: reviews,
    queryKey: customerKeys.reviews.mine(viewer.key),
    run: (source) => unwrapAsync(source.listMine({}, viewer.actor())),
    enabled: viewer.signedIn,
  });
}

export function usePostReview() {
  const { reviews } = useCustomerSources();
  const container = useContainer();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PostReviewInput): Promise<OwnReview> =>
      reviews === null
        ? Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()))
        : unwrapAsync(reviews.post(input, viewer.actor())),
    onSuccess: () => {
      container.haptics.play('actionConfirmed');
      void queryClient.invalidateQueries({ queryKey: customerKeys.reviews.all });
    },
    onError: () => {
      container.haptics.play('actionFailed');
    },
  });
}

export function useVoteHelpful() {
  const { reviews } = useCustomerSources();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { readonly reviewId: string; readonly helpful: boolean }) =>
      reviews === null
        ? Promise.reject(new DomainFailure(CustomerErrors.SourceUnavailable()))
        : unwrapAsync(reviews.voteHelpful(input, viewer.actor())),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: customerKeys.reviews.all });
    },
  });
}
