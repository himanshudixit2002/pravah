import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { DrawRow } from '@/features/customer/engagement/DrawRow';
import { useMyEntries, useUpcomingDraws } from '@/features/customer/engagement/use-engagement';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

/** The customer's draw entries and the draws coming up, each counting down to its reveal. */
export default function DrawsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const entries = useMyEntries();
  const upcoming = useUpcomingDraws();
  const stateOf = useScreenStateOf();
  const openDraw = (id: string) => {
    router.push({ pathname: '/draw/[id]', params: { id } });
  };

  return (
    <Screen
      title={t('customer.draws.title')}
      subtitle={t('customer.draws.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      refreshing={entries.query.isRefetching || upcoming.query.isRefetching}
      onRefresh={
        entries.available
          ? () => {
              void entries.query.refetch();
              void upcoming.query.refetch();
            }
          : undefined
      }
      testID="draws-screen"
    >
      <Section title={t('customer.draws.myEntries')}>
        <InlineState
          state={stateOf(entries.query, {
            available: entries.available,
            unavailableDescription: t('customer.unavailable.draws'),
            isEmpty: (groups) => groups.length === 0,
            empty: {
              title: t('customer.draws.noEntries'),
              description: t('customer.draws.noEntriesHelp'),
            },
          })}
        >
          <View>
            {(entries.query.data ?? []).map((group) => (
              <DrawRow
                key={group.draw.id}
                draw={group.draw}
                entries={group.entries}
                onPress={() => {
                  openDraw(group.draw.id);
                }}
              />
            ))}
          </View>
        </InlineState>
      </Section>
      {upcoming.available ? (
        <Section title={t('customer.draws.upcoming')}>
          <InlineState
            state={stateOf(upcoming.query, {
              isEmpty: (draws) => draws.length === 0,
              empty: { title: t('customer.draws.noUpcoming') },
            })}
          >
            <View>
              {(upcoming.query.data ?? []).map((draw) => (
                <DrawRow
                  key={draw.id}
                  draw={draw}
                  onPress={() => {
                    openDraw(draw.id);
                  }}
                />
              ))}
            </View>
          </InlineState>
        </Section>
      ) : null}
    </Screen>
  );
}
