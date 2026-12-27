import Ionicons from '@expo/vector-icons/Ionicons';
import { type Customer360Dto } from '@pravah/customers';
import { Avatar, Badge, Button, Card, Chip, Money, Text, useTheme } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { formatDate, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { useCustomer360 } from './use-customers';

/** A customer at a glance: contact, spend, what they owe, visits, segments and addresses. */
export function CustomerScreen({ customerId }: { readonly customerId: string }) {
  const { t } = useTranslation();
  const back = useBack();
  const { customers } = useBusinessServices();
  const customer = useCustomer360(customerId);
  return (
    <Screen
      title={customer.data?.customer.displayName ?? t('business.customers.detailTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={
        customers === null
          ? { status: 'ready' }
          : customer.isPending
            ? { status: 'loading' }
            : customer.isError
              ? { status: 'error', error: customer.error, onRetry: () => void customer.refetch() }
              : { status: 'ready' }
      }
      testID="customer-screen"
    >
      {customers === null ? (
        <UnavailableNotice description={t('business.unavailable.customers')} />
      ) : customer.data === undefined ? null : (
        <CustomerBody view={customer.data} />
      )}
    </Screen>
  );
}

function CustomerBody({ view }: { readonly view: Customer360Dto }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const locale = useLocale();
  const { timezone, can } = useBusinessSession();
  const { customer, stats, segments, addresses } = view;
  const owes = stats.outstanding.amount !== '0';
  return (
    <View className="gap-4">
      <View className="flex-row items-center gap-3">
        <Avatar name={customer.displayName} size="lg" />
        <View className="flex-1 gap-1">
          <Text variant="h3">{customer.displayName}</Text>
          <View className="flex-row flex-wrap gap-2">
            {customer.linked ? (
              <Badge label={t('business.customers.linked')} tone="success" size="sm" />
            ) : null}
            {customer.isB2b ? (
              <Badge label={t('business.customers.b2b')} tone="info" size="sm" />
            ) : null}
          </View>
        </View>
      </View>
      {customer.phone === null ? null : (
        <View className="flex-row gap-2">
          <Button
            variant="outline"
            size="sm"
            label={t('business.customers.call')}
            leftIcon={<Ionicons name="call-outline" size={16} color={theme.colors.foreground} />}
            onPress={() => void Linking.openURL(`tel:${customer.phone ?? ''}`)}
          />
          <Button
            variant="outline"
            size="sm"
            label={t('business.customers.whatsapp')}
            leftIcon={<Ionicons name="logo-whatsapp" size={16} color={theme.colors.foreground} />}
            onPress={() =>
              void Linking.openURL(`https://wa.me/${(customer.phone ?? '').replace(/\D/g, '')}`)
            }
          />
        </View>
      )}
      <View className="flex-row gap-3">
        <Card variant="outline" padding="md" className="flex-1">
          <Text variant="caption" tone="muted">
            {t('business.customers.lifetime')}
          </Text>
          <Money value={stats.lifetimeSpend} locale={locale} variant="h4" />
        </Card>
        <Card variant="outline" padding="md" className="flex-1">
          <Text variant="caption" tone="muted">
            {t('business.customers.outstanding')}
          </Text>
          <Money
            value={stats.outstanding}
            locale={locale}
            variant="h4"
            tone={owes ? 'warning' : 'default'}
          />
        </Card>
      </View>
      <Text variant="bodySm" tone="muted">
        {stats.lastPurchaseAt === null
          ? t('business.customers.noPurchases')
          : t('business.customers.visits', {
              visits: stats.visitCount,
              last: formatDate(stats.lastPurchaseAt, locale, timezone),
            })}
      </Text>
      {segments.length === 0 && customer.tags.length === 0 ? null : (
        <View className="flex-row flex-wrap gap-2">
          {segments.map((segment) => (
            <Chip key={segment.id} label={segment.name} size="sm" selected />
          ))}
          {customer.tags.map((tag) => (
            <Chip key={tag} label={tag} size="sm" />
          ))}
        </View>
      )}
      {addresses.map((address) => (
        <Text key={address.id} variant="bodySm">
          {[address.line1, address.line2, address.city, address.pincode]
            .filter((part) => part !== null && part !== '')
            .join(', ')}
        </Text>
      ))}
      {customer.notes === null ? null : (
        <Card variant="filled" padding="md">
          <Text variant="bodySm">{customer.notes}</Text>
        </Card>
      )}
      {can('invoice.create') ? (
        <Button
          label={t('business.customers.newInvoice')}
          fullWidth
          onPress={() => {
            router.push({
              pathname: '/manage/quick-invoice',
              params: {
                customerId: customer.id,
                customerName: customer.displayName,
                ...(customer.phone === null ? {} : { customerPhone: customer.phone }),
              },
            });
          }}
        />
      ) : null}
    </View>
  );
}
