import Ionicons from '@expo/vector-icons/Ionicons';
import { type Money as KernelMoney } from '@pravah/kernel';
import {
  Badge,
  Card,
  KpiCard,
  ListItem,
  PressableScale,
  Text,
  cn,
  tw,
  useTheme,
} from '@pravah/ui-native';
import { type Href, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Sparkline } from '../components/Sparkline';
import { type KpiTile, type TaskRow } from './today-model';

/** Two KPI tiles per row with animated counters; a card reporting cannot fill says why. */
export function KpiGrid({ tiles }: { readonly tiles: readonly KpiTile[] }) {
  const { t } = useTranslation();
  return (
    <View className="flex-row flex-wrap gap-3" testID="today-kpis">
      {tiles.map((tile) =>
        tile.status === 'ready' ? (
          <KpiCard
            key={tile.key}
            title={t(`business.today.kpis.${tile.key}`)}
            value={tile.value}
            format={tile.format}
            delta={tile.delta}
            deltaLabel={t('business.today.vsYesterday')}
            className="flex-1 basis-[46%]"
          />
        ) : (
          <Card
            key={tile.key}
            variant="outline"
            padding="md"
            className="min-w-40 flex-1 basis-[46%]"
          >
            <View className="gap-2">
              <Text variant="label" tone="muted">
                {t(`business.today.kpis.${tile.key}`)}
              </Text>
              <Text variant="h3" tone="muted">
                —
              </Text>
              <Text variant="caption" tone="muted">
                {t(`business.today.unavailableReasons.${tile.reason}`)}
              </Text>
            </View>
          </Card>
        ),
      )}
    </View>
  );
}

export function TrendCard({
  values,
  total,
  change,
  locale,
}: {
  readonly values: readonly number[];
  readonly total: KernelMoney;
  readonly change: number | null;
  readonly locale: string;
}) {
  const { t } = useTranslation();
  const summary =
    change === null
      ? t('business.today.trendSummary', { total: total.format({ locale }) })
      : t('business.today.trendSummaryChange', {
          total: total.format({ locale }),
          change: `${change > 0 ? '+' : ''}${Math.round(change * 100)}%`,
        });
  return (
    <Card variant="elevated" padding="md" testID="today-trend">
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text variant="label" tone="muted">
            {t('business.today.trendTitle')}
          </Text>
          <Text variant="h4">{total.format({ locale })}</Text>
          <Text variant="caption" tone="muted">
            {summary}
          </Text>
        </View>
        <Sparkline values={values} accessibilityLabel={summary} />
      </View>
    </Card>
  );
}

export function TaskList({ rows }: { readonly rows: readonly TaskRow[] }) {
  const { t } = useTranslation();
  const router = useRouter();
  if (rows.length === 0) {
    return (
      <Text variant="bodySm" tone="muted" testID="today-tasks-empty">
        {t('business.today.allClear')}
      </Text>
    );
  }
  return (
    <View accessibilityRole="list" testID="today-tasks">
      {rows.map((row, index) => (
        <ListItem
          key={row.kind}
          title={t(`business.today.tasks.${row.kind}`)}
          trailing={<Badge label={String(row.count)} tone="accent" variant="solid" size="sm" />}
          divider={index < rows.length - 1}
          onPress={() => {
            router.push(row.route);
          }}
        />
      ))}
    </View>
  );
}

interface QuickAction {
  readonly key: 'sale' | 'invoice' | 'scan' | 'stock' | 'claims' | 'customers' | 'announce';
  readonly icon: keyof typeof Ionicons.glyphMap;
  readonly href: Href;
}

const QUICK_ACTIONS: readonly QuickAction[] = [
  { key: 'sale', icon: 'calculator-outline', href: '/billing' },
  { key: 'invoice', icon: 'document-text-outline', href: '/manage/quick-invoice' },
  { key: 'scan', icon: 'scan-outline', href: '/scan' },
  { key: 'stock', icon: 'cube-outline', href: '/manage/stock' },
  { key: 'claims', icon: 'receipt-outline', href: '/manage/claims' },
  { key: 'customers', icon: 'people-outline', href: '/manage/customers' },
  { key: 'announce', icon: 'megaphone-outline', href: '/manage/announcements' },
];

/** One tap to the counter's everyday jobs. */
export function QuickActions() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  return (
    <View className="flex-row flex-wrap gap-3" testID="today-quick-actions">
      {QUICK_ACTIONS.map((action) => (
        <PressableScale
          key={action.key}
          accessibilityRole="button"
          accessibilityLabel={t(`business.today.actions.${action.key}`)}
          haptic="light"
          containerStyle={{ width: '30%', flexGrow: 1 }}
          className={cn('items-center gap-2 rounded-2xl border p-3', tw.card, tw.border)}
          onPress={() => {
            router.push(action.href);
          }}
          testID={`today-action-${action.key}`}
        >
          <Ionicons name={action.icon} size={24} color={theme.colors.primary} />
          <Text variant="caption" weight="medium" align="center" numberOfLines={2}>
            {t(`business.today.actions.${action.key}`)}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}
