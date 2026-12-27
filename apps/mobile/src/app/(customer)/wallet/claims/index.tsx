import { Button } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { ClaimRow } from '@/features/customer/claims/ClaimRow';
import { useClaims } from '@/features/customer/claims/use-claims';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';

/** Every claim the customer submitted, with live status as businesses review them. */
export default function ClaimsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const fmt = useFormatters();
  const claims = useClaims();
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.claims.title')}
      subtitle={t('customer.claims.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(claims.query, {
        available: claims.available,
        unavailableDescription: t('customer.unavailable.claims'),
        isEmpty: (items) => items.length === 0,
        empty: {
          title: t('customer.claims.emptyTitle'),
          description: t('customer.claims.emptyDescription'),
          action: {
            label: t('customer.wallet.scanToClaim'),
            onPress: () => {
              router.navigate('/scan');
            },
          },
        },
      })}
      refreshing={claims.query.isRefetching}
      onRefresh={claims.available ? () => void claims.query.refetch() : undefined}
      testID="claims-screen"
    >
      <View>
        {(claims.query.data ?? []).map((claim) => (
          <ClaimRow
            key={claim.id}
            claim={claim}
            fmt={fmt}
            onPress={() => {
              router.push({ pathname: '/wallet/claims/[claimId]', params: { claimId: claim.id } });
            }}
          />
        ))}
      </View>
      <Button
        variant="outline"
        label={t('customer.claims.newClaim')}
        onPress={() => {
          router.push('/wallet/claims/new');
        }}
        fullWidth
      />
    </Screen>
  );
}
