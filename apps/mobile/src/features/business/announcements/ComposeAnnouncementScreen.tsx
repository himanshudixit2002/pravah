import {
  Button,
  Input,
  Radio,
  RadioGroup,
  SegmentedControl,
  Text,
  TextArea,
  useToast,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { type AnnouncementAudience } from '../data/gateways/announcements';
import { useBusinessServices } from '../data/services';
import {
  BODY_MAX,
  SCHEDULE_OPTIONS,
  TITLE_MAX,
  checkAnnouncement,
  type AnnouncementProblem,
  type ScheduleOption,
} from './announcement-form';
import { usePublishAnnouncement, useSegments } from './use-announcements';

/**
 * Compose and publish an announcement to followers or a customer segment, now or later.
 * Marketplace applies consent and the frequency cap for segments when it publishes.
 */
export function ComposeAnnouncementScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const toast = useToast();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { announcements } = useBusinessServices();
  const publish = usePublishAnnouncement();
  const [idempotencyKey] = useState(() => container.ids.next());
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<AnnouncementAudience>('followers');
  const [segmentId, setSegmentId] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<ScheduleOption>('now');
  const [problems, setProblems] = useState<readonly AnnouncementProblem[]>([]);
  const segments = useSegments(audience === 'segment');
  const has = (problem: AnnouncementProblem) => problems.includes(problem);

  const submit = () => {
    const checked = checkAnnouncement(
      { title, body, audience, segmentId, schedule },
      container.clock.now(),
      idempotencyKey,
    );
    if (!checked.ok) {
      setProblems(checked.problems);
      return;
    }
    setProblems([]);
    publish.mutate(checked.input, {
      onSuccess: () => {
        container.haptics.play('actionConfirmed');
        toast.show({
          title:
            schedule === 'now'
              ? t('business.announcements.published')
              : t('business.announcements.scheduled'),
          tone: 'success',
        });
        back();
      },
    });
  };

  return (
    <Screen
      title={t('business.announcements.composeTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      testID="announcement-compose-screen"
    >
      {announcements === null ? (
        <UnavailableNotice description={t('business.unavailable.announcements')} />
      ) : null}
      <Input
        label={t('business.announcements.titleLabel')}
        value={title}
        onChangeText={setTitle}
        maxLength={TITLE_MAX}
        errorText={has('titleRequired') ? t('business.announcements.titleRequired') : undefined}
      />
      <TextArea
        label={t('business.announcements.bodyLabel')}
        value={body}
        onChangeText={setBody}
        maxLength={BODY_MAX}
        minRows={5}
        errorText={has('bodyRequired') ? t('business.announcements.bodyRequired') : undefined}
      />
      <View className="gap-2">
        <Text variant="label">{t('business.announcements.audience')}</Text>
        <SegmentedControl<AnnouncementAudience>
          accessibilityLabel={t('business.announcements.audience')}
          value={audience}
          onChange={setAudience}
          options={[
            { value: 'followers', label: t('business.announcements.followers') },
            { value: 'segment', label: t('business.announcements.segment') },
          ]}
        />
        {audience === 'segment' ? (
          <RadioGroup
            value={segmentId}
            onChange={setSegmentId}
            accessibilityLabel={t('business.announcements.segment')}
          >
            {(segments.data ?? []).map((segment) => (
              <Radio key={segment.id} value={segment.id} label={segment.name} />
            ))}
          </RadioGroup>
        ) : null}
        {has('segmentRequired') ? (
          <Text variant="caption" tone="danger" accessibilityRole="alert">
            {t('business.announcements.segmentRequired')}
          </Text>
        ) : null}
      </View>
      <View className="gap-2">
        <Text variant="label">{t('business.announcements.when')}</Text>
        <RadioGroup
          value={schedule}
          onChange={(value) => {
            setSchedule(SCHEDULE_OPTIONS.find((option) => option === value) ?? 'now');
          }}
          accessibilityLabel={t('business.announcements.when')}
        >
          {SCHEDULE_OPTIONS.map((option) => (
            <Radio
              key={option}
              value={option}
              label={t(`business.announcements.schedule.${option}`)}
            />
          ))}
        </RadioGroup>
      </View>
      {publish.isError ? (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert">
          {describeError(publish.error).message}
        </Text>
      ) : null}
      <Button
        label={
          schedule === 'now'
            ? t('business.announcements.publishNow')
            : t('business.announcements.schedulePublish')
        }
        size="lg"
        fullWidth
        loading={publish.isPending}
        disabled={announcements === null}
        onPress={submit}
      />
    </Screen>
  );
}
