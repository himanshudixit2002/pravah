import { Badge, Card, Money, ProgressBar, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type LoyaltySummary } from '../data/engagement';
import { useFormatters } from '../shared/use-formatters';

/**
 * Progress from the current tier's threshold to the next one, on lifetime points (0..1); 1 once
 * the top tier is reached.
 */
export function tierProgress(summary: Pick<LoyaltySummary, 'lifetimePoints' | 'tier' | 'nextTier'>): number {
  if (summary.nextTier === null) return 1;
  const floor = summary.tier?.threshold ?? 0;
  const span = summary.nextTier.threshold - floor;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (summary.lifetimePoints - floor) / span));
}

/** Points, tier and the way to the next tier at one business. */
export function LoyaltyCard({
  summary,
  onPress,
}: {
  readonly summary: LoyaltySummary;
  readonly onPress?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const toNext =
    summary.nextTier === null ? 0 : Math.max(0, summary.nextTier.threshold - summary.lifetimePoints);
  const body = (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="h4" className="flex-1" numberOfLines={1}>
          {summary.businessName}
        </Text>
        {summary.tier !== null ? <Badge label={summary.tier.name} tone="accent" size="sm" /> : null}
      </View>
      <View className="flex-row items-baseline gap-2">
        <Text variant="h2">{t('customer.loyalty.points', { n: summary.balance })}</Text>
        <Money value={summary.balanceValue} locale={fmt.locale} variant="bodySm" tone="muted" weight="regular" />
      </View>
      {summary.nextTier !== null ? (
        <ProgressBar
          value={tierProgress(summary)}
          tone="accent"
          label={t('customer.loyalty.toNextTier', { n: toNext, tier: summary.nextTier.name })}
        />
      ) : (
        <Text variant="caption" tone="muted">
          {t('customer.loyalty.topTier')}
        </Text>
      )}
      {summary.expiringPoints > 0 && summary.expiringAt !== null ? (
        <Text variant="caption" tone="warning">
          {t('customer.loyalty.expiring', {
            n: summary.expiringPoints,
            date: fmt.date(summary.expiringAt),
          })}
        </Text>
      ) : null}
    </View>
  );
  return onPress === undefined ? (
    <Card variant="outline" padding="md">
      {body}
    </Card>
  ) : (
    <Card variant="outline" padding="md" onPress={onPress} accessibilityLabel={summary.businessName}>
      {body}
    </Card>
  );
}
