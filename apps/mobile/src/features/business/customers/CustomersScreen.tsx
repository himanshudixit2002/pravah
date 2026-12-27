import { Badge, ListItem, SearchBar, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { formatMoney, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { MIN_CUSTOMER_QUERY, useCustomerSearch } from './use-customers';

/** The CRM in your pocket: search by name, phone or email; the newest customers otherwise. */
export function CustomersScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const locale = useLocale();
  const { customers } = useBusinessServices();
  const { can } = useBusinessSession();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const search = useCustomerSearch(query, { listWhenEmpty: true });
  const items = search.data?.items ?? [];
  const tooShort = query.trim().length > 0 && query.trim().length < MIN_CUSTOMER_QUERY;

  const state =
    customers === null || !can('customer.view')
      ? ({ status: 'ready' } as const)
      : search.isPending && !tooShort
        ? ({ status: 'loading' } as const)
        : search.isError
          ? ({
              status: 'error',
              error: search.error,
              onRetry: () => void search.refetch(),
            } as const)
          : ({ status: 'ready' } as const);

  return (
    <Screen
      title={t('business.customers.title')}
      onBack={back}
      edges={['top', 'bottom']}
      testID="customers-screen"
    >
      {customers === null ? (
        <UnavailableNotice description={t('business.unavailable.customers')} />
      ) : null}
      {can('customer.view') ? null : (
        <UnavailableNotice description={t('business.customers.notAllowed')} />
      )}
      {customers === null ? null : (
        <SearchBar
          value={text}
          onChangeText={setText}
          onDebouncedChange={setQuery}
          placeholder={t('business.customers.search')}
          accessibilityLabel={t('business.customers.search')}
          loading={search.isFetching}
          clearLabel={t('business.picker.clear')}
          testID="customers-search"
        />
      )}
      {state.status === 'loading' ? <Text tone="muted">{t('common.loading')}</Text> : null}
      {state.status === 'error' ? (
        <Text tone="danger" accessibilityRole="alert">
          {t('errors.title')}
        </Text>
      ) : null}
      {search.isSuccess && items.length === 0 ? (
        <Text tone="muted">{t('business.customers.noResults')}</Text>
      ) : null}
      <View accessibilityRole="list">
        {items.map((customer, index) => (
          <ListItem
            key={customer.id}
            title={customer.displayName}
            subtitle={
              customer.stats === null
                ? (customer.phone ?? customer.email ?? undefined)
                : t('business.customers.rowStats', {
                    contact: customer.phone ?? customer.email ?? '',
                    spend: formatMoney(customer.stats.lifetimeSpend, locale),
                  })
            }
            trailing={
              customer.stats !== null && customer.stats.outstanding.amount !== '0' ? (
                <Badge label={t('business.customers.owes')} tone="warning" size="sm" />
              ) : undefined
            }
            divider={index < items.length - 1}
            onPress={() => {
              router.push({
                pathname: '/manage/customers/[customerId]',
                params: { customerId: customer.id },
              });
            }}
          />
        ))}
      </View>
    </Screen>
  );
}
