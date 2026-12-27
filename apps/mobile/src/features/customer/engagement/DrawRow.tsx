import { Badge, CountdownTimer, ListItem, type BadgeTone } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { type DrawStatus, type DrawSummary } from '../data/engagement';

export const DRAW_STATUS_KEYS = {
  draft: 'customer.draws.status.scheduled',
  scheduled: 'customer.draws.status.scheduled',
  committed: 'customer.draws.status.committed',
  running: 'customer.draws.status.running',
  completed: 'customer.draws.status.completed',
  cancelled: 'customer.draws.status.cancelled',
} as const satisfies Record<DrawStatus, string>;

export function drawTone(status: DrawStatus): BadgeTone {
  switch (status) {
    case 'running':
      return 'accent';
    case 'completed':
      return 'success';
    case 'cancelled':
      return 'danger';
    case 'committed':
      return 'warning';
    case 'draft':
    case 'scheduled':
      return 'info';
  }
}

/** A draw in a list: name, business and entries, with a live countdown until it runs. */
export function DrawRow({
  draw,
  entries,
  onPress,
}: {
  readonly draw: DrawSummary;
  /** Shown instead of the summary's own count (the entries list groups them). */
  readonly entries?: number | undefined;
  readonly onPress: () => void;
}) {
  const { t } = useTranslation();
  const count = entries ?? draw.myEntries;
  const subtitle = [
    draw.businessName,
    count > 0 ? t('customer.draws.entries', { n: count }) : null,
    draw.topPrize === null ? null : t('customer.draws.topPrize', { prize: draw.topPrize }),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const counting = draw.status === 'scheduled' && draw.scheduledAt !== null;
  return (
    <ListItem
      title={draw.name}
      subtitle={subtitle}
      trailing={
        counting && draw.scheduledAt !== null ? (
          <CountdownTimer
            target={draw.scheduledAt}
            textVariant="label"
            expiredLabel={t('customer.draws.status.running')}
            accessibilityLabel={t('customer.draws.countdownLabel')}
          />
        ) : (
          <Badge label={t(DRAW_STATUS_KEYS[draw.status])} tone={drawTone(draw.status)} size="sm" />
        )
      }
      onPress={onPress}
      divider
    />
  );
}
