import Ionicons from '@expo/vector-icons/Ionicons';
import { isUuid } from '@pravah/kernel';
import { Button, IconButton, Image, Input, Rating, Text, TextArea, useTheme } from '@pravah/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import {
  MAX_REVIEW_PHOTOS,
  REVIEW_BODY_MAX,
  REVIEW_TITLE_MAX,
  type LocalPhoto,
  type ReviewSubjectType,
} from '@/features/customer/data/reviews';
import { addPhotos, toPostReview, type ReviewProblem } from '@/features/customer/reviews/review-draft';
import { usePostReview } from '@/features/customer/reviews/use-reviews';
import { ComingSoonNotice } from '@/features/customer/shared/components/Section';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useCustomerSources } from '@/features/customer/data/CustomerSourcesProvider';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';

const PROBLEM_KEYS = {
  ratingRequired: 'customer.reviews.errors.ratingRequired',
  titleTooLong: 'customer.reviews.errors.titleTooLong',
  bodyTooLong: 'customer.reviews.errors.bodyTooLong',
  tooManyPhotos: 'customer.reviews.errors.tooManyPhotos',
} as const satisfies Record<ReviewProblem, string>;

const THUMB = 72;

/** Write a review of a business or a product: stars, optional text and up to five photos. */
export default function WriteReviewScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const back = useBack();
  const describe = useCustomerErrorMessage();
  const { reviews } = useCustomerSources();
  const params = useLocalSearchParams<{
    subjectType?: string;
    subjectId?: string;
    organizationId?: string;
    name?: string;
    invoiceId?: string;
  }>();
  const post = usePostReview();
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<readonly LocalPhoto[]>([]);
  const [problem, setProblem] = useState<ReviewProblem | null>(null);
  const subjectType: ReviewSubjectType = params.subjectType === 'product' ? 'product' : 'business';
  const subjectId = isUuid(params.subjectId) ? params.subjectId : null;
  const organizationId = isUuid(params.organizationId) ? params.organizationId : null;
  const invoiceId = isUuid(params.invoiceId) ? params.invoiceId : null;

  const pickPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_REVIEW_PHOTOS - photos.length,
      quality: 0.8,
    });
    if (result.canceled) return;
    setPhotos((current) =>
      addPhotos(
        current,
        result.assets.map((asset) => ({
          uri: asset.uri,
          mimeType: asset.mimeType ?? 'image/jpeg',
          fileName: asset.fileName ?? null,
        })),
      ),
    );
  };

  const submit = () => {
    if (subjectId === null || organizationId === null) return;
    const draft = toPostReview(
      { subjectType, subjectId, organizationId },
      { rating, title, body, photos },
      invoiceId,
    );
    if (!draft.ok) {
      setProblem(draft.problem);
      return;
    }
    setProblem(null);
    post.mutate(draft.value, { onSuccess: back });
  };

  return (
    <Screen
      title={t('customer.reviews.writeTitle')}
      subtitle={params.name}
      onBack={back}
      edges={['top', 'bottom']}
      testID="write-review-screen"
    >
      {reviews === null ? (
        <ComingSoonNotice description={t('customer.unavailable.reviews')} />
      ) : subjectId === null || organizationId === null ? (
        <Text tone="danger">{t('customer.reviews.errors.subjectMissing')}</Text>
      ) : (
        <>
          <View className="items-center gap-2">
            <Text variant="label">{t('customer.reviews.yourRating')}</Text>
            <Rating
              value={rating}
              onChange={(value) => {
                setRating(value);
                setProblem(null);
              }}
              size={36}
              gap={8}
              accessibilityLabel={t('customer.reviews.yourRating')}
              accessibilityValueText={(current, count) =>
                t('public.reviews.ratingValue', { rating: current, total: count })
              }
            />
          </View>
          <Input
            label={t('customer.reviews.titleLabel')}
            value={title}
            onChangeText={setTitle}
            maxLength={REVIEW_TITLE_MAX}
          />
          <TextArea
            label={t('customer.reviews.bodyLabel')}
            placeholder={t('customer.reviews.bodyPlaceholder')}
            value={body}
            onChangeText={setBody}
            maxLength={REVIEW_BODY_MAX}
            minRows={5}
          />
          <View className="gap-2">
            <Text variant="label">
              {t('customer.reviews.photos', { n: photos.length, max: MAX_REVIEW_PHOTOS })}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {photos.map((photo, index) => (
                <View key={photo.uri}>
                  <Image
                    source={photo.uri}
                    radius={10}
                    style={{ width: THUMB, height: THUMB }}
                    accessibilityLabel={t('public.reviews.photo', { n: index + 1 })}
                  />
                  <IconButton
                    icon={<Ionicons name="close" size={14} color={theme.colors.foreground} />}
                    accessibilityLabel={t('customer.reviews.removePhoto', { n: index + 1 })}
                    size="sm"
                    variant="secondary"
                    round
                    style={{ position: 'absolute', top: -6, right: -6 }}
                    onPress={() => {
                      setPhotos((current) => current.filter((item) => item.uri !== photo.uri));
                    }}
                  />
                </View>
              ))}
              {photos.length < MAX_REVIEW_PHOTOS ? (
                <IconButton
                  icon={<Ionicons name="camera-outline" size={24} color={theme.colors.primary} />}
                  accessibilityLabel={t('customer.reviews.addPhotos')}
                  variant="outline"
                  size="lg"
                  onPress={() => void pickPhotos()}
                />
              ) : null}
            </ScrollView>
          </View>
          {problem !== null ? (
            <Text tone="danger" accessibilityRole="alert">
              {t(PROBLEM_KEYS[problem])}
            </Text>
          ) : null}
          <InlineError error={post.error === null ? null : describe(post.error)} />
          <Button
            label={t('customer.reviews.post')}
            loading={post.isPending}
            loadingLabel={t('customer.reviews.posting')}
            onPress={submit}
            fullWidth
            size="lg"
            testID="review-post"
          />
        </>
      )}
    </Screen>
  );
}
