import { Button, Chip, ListItem, SearchBar, SegmentedControl, Text } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { type SearchFilters, type SearchHit, type SearchKind } from '@/features/customer/data/marketplace';
import { activeFilterCount, filtersFromParams } from '@/features/customer/marketplace/search-filters';
import { SEARCH_KIND_KEYS, SearchHitRow } from '@/features/customer/marketplace/SearchHitRow';
import {
  useRecentSearches,
  useRecordRecentSearch,
  useSearch,
  useSuggestions,
} from '@/features/customer/marketplace/use-marketplace';
import { useNearbyLocation } from '@/features/customer/marketplace/use-nearby';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

type KindTab = 'all' | SearchKind;

const MAX_QUERY = 200;

/** Typo-tolerant search across businesses, products and offers, with instant suggestions. */
export default function SearchScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const params = useLocalSearchParams<{ q?: string; category?: string }>();
  const initialQuery = typeof params.q === 'string' ? params.q.slice(0, MAX_QUERY) : '';
  const [text, setText] = useState(initialQuery);
  const [typed, setTyped] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);
  const [kind, setKind] = useState<KindTab>('all');
  const [filters, setFilters] = useState<SearchFilters>(() =>
    filtersFromParams({ category: typeof params.category === 'string' ? params.category : undefined }),
  );
  const location = useNearbyLocation();
  const searching = submitted.trim() !== '' || filters.category !== null;
  const search = useSearch(
    {
      query: submitted.trim(),
      kind: kind === 'all' ? null : kind,
      filters: { ...filters, near: location.coords },
    },
    searching,
  );
  const suggestions = useSuggestions(typed !== submitted ? typed : '');
  const recent = useRecentSearches();
  const record = useRecordRecentSearch();
  const stateOf = useScreenStateOf();
  const hits = search.query.data?.pages.flatMap((page) => page.hits) ?? [];

  const submit = (query: string) => {
    const trimmed = query.trim().slice(0, MAX_QUERY);
    setText(trimmed);
    setTyped(trimmed);
    setSubmitted(trimmed);
    if (trimmed !== '') record.mutate(trimmed);
  };

  const open = (hit: SearchHit) => {
    if (hit.kind === 'product' && hit.productSlug !== null) {
      router.push({
        pathname: '/business/[slug]/product/[productSlug]',
        params: { slug: hit.businessSlug, productSlug: hit.productSlug },
      });
    } else if (hit.kind === 'offer' && hit.campaignId !== null) {
      router.push({
        pathname: '/business/[slug]/offers/[campaignId]',
        params: { slug: hit.businessSlug, campaignId: hit.campaignId },
      });
    } else {
      router.push({ pathname: '/business/[slug]', params: { slug: hit.businessSlug } });
    }
  };

  const toggle = (key: 'openNow' | 'hasOffers' | 'verified') => {
    setFilters((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <Screen
      title={t('public.search.title')}
      onBack={back}
      edges={['top', 'bottom']}
      testID="search-screen"
    >
      <SearchBar
        value={text}
        onChangeText={setText}
        onDebouncedChange={setTyped}
        onSubmit={submit}
        autoFocus={initialQuery === '' && filters.category === null}
        returnKeyType="search"
        placeholder={t('public.home.searchPlaceholder')}
        accessibilityLabel={t('public.search.title')}
        clearLabel={t('public.search.clear')}
        loading={search.query.isFetching && !search.query.isFetchingNextPage}
        testID="search-input"
      />

      {typed.trim().length >= 2 && typed !== submitted && (suggestions.query.data?.length ?? 0) > 0 ? (
        <View accessibilityLabel={t('public.search.suggestions')}>
          {(suggestions.query.data ?? []).map((suggestion) => (
            <ListItem
              key={`${suggestion.kind}-${suggestion.text}`}
              title={suggestion.text}
              subtitle={t(SEARCH_KIND_KEYS[suggestion.kind])}
              onPress={() => {
                submit(suggestion.text);
              }}
              chevron={false}
              divider
            />
          ))}
        </View>
      ) : null}

      {!searching ? (
        (recent.query.data?.length ?? 0) > 0 ? (
          <View className="gap-2">
            <Text variant="label" tone="muted">
              {t('public.search.recent')}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {(recent.query.data ?? []).map((query) => (
                <Chip
                  key={query}
                  label={query}
                  size="sm"
                  onPress={() => {
                    submit(query);
                  }}
                />
              ))}
            </View>
          </View>
        ) : (
          <Text tone="muted">{t('public.search.hint')}</Text>
        )
      ) : (
        <>
          <SegmentedControl<KindTab>
            accessibilityLabel={t('public.search.kindLabel')}
            value={kind}
            onChange={setKind}
            size="sm"
            options={[
              { value: 'all', label: t('public.search.kinds.all') },
              { value: 'business', label: t('public.search.kinds.business') },
              { value: 'product', label: t('public.search.kinds.product') },
              { value: 'offer', label: t('public.search.kinds.offer') },
            ]}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-4"
            contentContainerClassName="gap-2 px-4"
            accessibilityLabel={t('public.search.filters', { n: activeFilterCount(filters) })}
          >
            {filters.category !== null ? (
              <Chip
                size="sm"
                selected
                label={filters.category}
                onPress={() => {
                  setFilters((current) => ({ ...current, category: null }));
                }}
                onRemove={() => {
                  setFilters((current) => ({ ...current, category: null }));
                }}
                removeLabel={t('public.search.clear')}
              />
            ) : null}
            <Chip size="sm" label={t('public.search.openNow')} selected={filters.openNow} onPress={() => toggle('openNow')} />
            <Chip size="sm" label={t('public.search.hasOffers')} selected={filters.hasOffers} onPress={() => toggle('hasOffers')} />
            <Chip size="sm" label={t('public.search.verified')} selected={filters.verified} onPress={() => toggle('verified')} />
            <Chip
              size="sm"
              label={t('public.search.rating')}
              selected={filters.minRating !== null}
              onPress={() => {
                setFilters((current) => ({ ...current, minRating: current.minRating === null ? 4 : null }));
              }}
            />
            <Chip
              size="sm"
              label={t('public.search.nearest')}
              selected={filters.sort === 'distance'}
              disabled={location.coords === null}
              onPress={() => {
                setFilters((current) => ({
                  ...current,
                  sort: current.sort === 'distance' ? 'relevance' : 'distance',
                }));
              }}
            />
          </ScrollView>
          <InlineState
            state={stateOf(search.query, {
              available: search.available,
              unavailableDescription: t('public.unavailable.search'),
              isEmpty: () => hits.length === 0,
              empty: { title: t('public.search.noResults'), description: t('public.search.noResultsHelp') },
            })}
          >
            <View>
              {hits.map((hit) => (
                <SearchHitRow
                  key={`${hit.kind}-${hit.id}`}
                  hit={hit}
                  onPress={() => {
                    open(hit);
                  }}
                />
              ))}
            </View>
            {search.query.hasNextPage ? (
              <Button
                variant="ghost"
                label={t('public.search.more')}
                loading={search.query.isFetchingNextPage}
                onPress={() => void search.query.fetchNextPage()}
                fullWidth
              />
            ) : null}
          </InlineState>
        </>
      )}
    </Screen>
  );
}
