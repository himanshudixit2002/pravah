import { Card, ListItem, Text, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { LinkVerificationForm } from '@/features/customer/account/LinkVerificationForm';
import { useLinkedBusinesses } from '@/features/customer/account/use-linking';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';

/** Businesses linked to the account, and verifying the contact another business recorded. */
export default function LinkedBusinessesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const toast = useToast();
  const fmt = useFormatters();
  const linked = useLinkedBusinesses();
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.linked.title')}
      subtitle={t('customer.linked.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      refreshing={linked.query.isRefetching}
      onRefresh={linked.available ? () => void linked.query.refetch() : undefined}
      testID="linked-businesses-screen"
    >
      <InlineState
        state={stateOf(linked.query, {
          available: linked.available,
          unavailableDescription: t('customer.unavailable.linkedBusinesses'),
          isEmpty: (items) => items.length === 0,
          empty: {
            title: t('customer.linked.emptyTitle'),
            description: t('customer.linked.emptyDescription'),
          },
        })}
      >
        <View>
          {(linked.query.data ?? []).map((business) => (
            <ListItem
              key={business.organizationId}
              title={business.organizationName}
              subtitle={t('customer.linked.linkedOn', { date: fmt.date(business.linkedAt) })}
              onPress={() => {
                router.push({
                  pathname: '/business/[slug]',
                  params: { slug: business.organizationSlug },
                });
              }}
              divider
            />
          ))}
        </View>
      </InlineState>
      {linked.available ? (
        <Section title={t('customer.linked.verifyTitle')}>
          <Card variant="outline" padding="md">
            <View className="gap-3">
              <Text variant="bodySm" tone="muted">
                {t('customer.linked.verifyHelp')}
              </Text>
              <LinkVerificationForm
                onLinked={(count) => {
                  toast.show({
                    title: t('customer.linked.linkedToast', { n: count }),
                    tone: 'success',
                  });
                }}
              />
            </View>
          </Card>
        </Section>
      ) : null}
    </Screen>
  );
}
