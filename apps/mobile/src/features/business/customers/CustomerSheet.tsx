import { type Phone } from '@pravah/kernel';
import { BottomSheet, Button, Input, ListItem, PhoneInput, Spinner, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type CartCustomer } from '../cart/cart';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { useBusinessServices } from '../data/services';
import { useCustomerSearch, useRecordCustomer } from './use-customers';

export interface CustomerSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSelect: (customer: CartCustomer) => void;
}

/**
 * The customer for a bill, found by mobile number (the way Indian counters know their regulars),
 * or recorded on the spot with a name. Recording an existing number returns that customer.
 */
export function CustomerSheet({ open, onClose, onSelect }: CustomerSheetProps) {
  const { t } = useTranslation();
  const { customers } = useBusinessServices();
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('business.customerPicker.title')}
      snapPoints={[0.85]}
      scrollable
      closeLabel={t('common.close')}
      testID="customer-sheet"
    >
      {customers === null ? (
        <UnavailableNotice description={t('business.unavailable.customers')} />
      ) : (
        <CustomerForm
          onSelect={(customer) => {
            onSelect(customer);
            onClose();
          }}
        />
      )}
    </BottomSheet>
  );
}

function CustomerForm({ onSelect }: { readonly onSelect: (customer: CartCustomer) => void }) {
  const { t } = useTranslation();
  const describeError = useBusinessErrorMessage();
  const [digits, setDigits] = useState('');
  const [phone, setPhone] = useState<Phone | null>(null);
  const [name, setName] = useState('');
  const search = useCustomerSearch(phone === null ? '' : digits);
  const record = useRecordCustomer();
  const matches = search.data?.items ?? [];

  const create = () => {
    if (phone === null || name.trim() === '') return;
    record.mutate(
      { name, phone: phone.e164 },
      {
        onSuccess: ({ customer }) => {
          onSelect({ id: customer.id, name: customer.displayName, phone: customer.phone });
        },
      },
    );
  };

  return (
    <View className="gap-4">
      <PhoneInput
        label={t('business.customerPicker.phone')}
        value={digits}
        onChangeText={setDigits}
        onChangePhone={setPhone}
        dialCode="+91"
        testID="customer-phone"
      />
      {phone === null ? (
        <Text variant="caption" tone="muted">
          {t('business.customerPicker.phoneHelp')}
        </Text>
      ) : null}
      {search.isFetching ? <Spinner accessibilityLabel={t('common.loading')} /> : null}
      {matches.length > 0 ? (
        <View accessibilityRole="list">
          {matches.map((customer, index) => (
            <ListItem
              key={customer.id}
              title={customer.displayName}
              subtitle={customer.phone ?? undefined}
              divider={index < matches.length - 1}
              onPress={() => {
                onSelect({ id: customer.id, name: customer.displayName, phone: customer.phone });
              }}
            />
          ))}
        </View>
      ) : null}
      {phone !== null && search.isSuccess && matches.length === 0 ? (
        <View className="gap-3">
          <Text variant="bodySm" tone="muted">
            {t('business.customerPicker.noMatch')}
          </Text>
          <Input
            label={t('business.customerPicker.name')}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            testID="customer-name"
          />
          <Button
            label={t('business.customerPicker.create')}
            loading={record.isPending}
            disabled={name.trim() === ''}
            onPress={create}
            testID="customer-create"
          />
        </View>
      ) : null}
      {search.isError ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {describeError(search.error).message}
        </Text>
      ) : null}
      {record.isError ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {describeError(record.error).message}
        </Text>
      ) : null}
    </View>
  );
}
