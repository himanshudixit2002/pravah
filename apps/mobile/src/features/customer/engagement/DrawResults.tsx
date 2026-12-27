import { Badge, ListItem } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type DrawResult, type DrawTier } from '../data/engagement';

/** Winners in rank order, with their tier's prize; alternates are marked. */
export function DrawResults({
  results,
  tiers,
}: {
  readonly results: readonly DrawResult[];
  readonly tiers: readonly DrawTier[];
}) {
  const { t } = useTranslation();
  const tierName = (tierNo: number) => tiers.find((tier) => tier.tierNo === tierNo)?.name ?? null;
  return (
    <View testID="draw-results">
      {[...results]
        .sort((a, b) => Number(a.isAlternate) - Number(b.isAlternate) || a.rank - b.rank)
        .map((result) => (
          <ListItem
            key={`${result.rank}-${result.tierNo}`}
            title={result.winnerName}
            subtitle={[tierName(result.tierNo), result.prizeName]
              .filter((part): part is string => part !== null)
              .join(' · ')}
            trailing={
              result.isAlternate ? (
                <Badge label={t('public.draw.alternate')} size="sm" />
              ) : (
                <Badge label={t('public.draw.rank', { n: result.rank })} tone="accent" size="sm" />
              )
            }
            chevron={false}
            divider
          />
        ))}
    </View>
  );
}
