import { Avatar, Chip, ListItem, SearchBar, Spinner, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSearch } from '../marketplace/use-marketplace';
import { DEFAULT_SEARCH_FILTERS } from '../marketplace/search-filters';

export interface PickedBusiness {
  readonly organizationId: string;
  readonly name: string;
}

export interface BusinessPickerProps {
  readonly value: PickedBusiness | null;
  readonly onChange: (business: PickedBusiness | null) => void;
  readonly errorText?: string | undefined;
}

const MAX_RESULTS = 6;

/** Finds the business a bill came from by name (marketplace directory search). */
export function BusinessPicker({ value, onChange, errorText }: BusinessPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const searching = debounced.trim().length >= 2 && value === null;
  const { available, query: search } = useSearch(
    { query: debounced.trim(), kind: 'business', filters: DEFAULT_SEARCH_FILTERS },
    searching,
  );
  const hits = search.data?.pages.flatMap((page) => page.hits).slice(0, MAX_RESULTS) ?? [];

  if (value !== null) {
    return (
      <View className="gap-1.5">
        <Text variant="label">{t('customer.claimForm.business')}</Text>
        <View className="flex-row">
          <Chip
            label={value.name}
            selected
            onPress={() => {
              onChange(null);
            }}
            onRemove={() => {
              onChange(null);
            }}
            removeLabel={t('customer.claimForm.changeBusiness')}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="gap-2">
      <Text variant="label">{t('customer.claimForm.business')}</Text>
      <SearchBar
        value={query}
        onChangeText={setQuery}
        onDebouncedChange={setDebounced}
        placeholder={t('customer.claimForm.businessPlaceholder')}
        accessibilityLabel={t('customer.claimForm.business')}
        clearLabel={t('common.close')}
        loading={searching && search.isFetching}
        testID="claim-business-search"
      />
      {errorText ? (
        <Text variant="caption" tone="danger">
          {errorText}
        </Text>
      ) : null}
      {!available ? (
        <Text variant="caption" tone="muted">
          {t('customer.unavailable.businessSearch')}
        </Text>
      ) : searching && search.isPending ? (
        <Spinner accessibilityLabel={t('common.loading')} />
      ) : searching && hits.length === 0 ? (
        <Text variant="caption" tone="muted">
          {t('customer.claimForm.noBusiness')}
        </Text>
      ) : (
        hits.map((hit) => (
          <ListItem
            key={hit.id}
            title={hit.title}
            subtitle={hit.subtitle ?? undefined}
            leading={<Avatar name={hit.title} source={hit.imageUrl} size="sm" shape="rounded" />}
            onPress={() => {
              onChange({ organizationId: hit.organizationId, name: hit.title });
            }}
          />
        ))
      )}
    </View>
  );
}
