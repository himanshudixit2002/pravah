import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, IconButton, SectionHeader, useTheme } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CardGridSkeleton } from '@/components/Skeletons';
import { PushPermissionCard } from '@/components/NotificationPermissionPrompt';
import { Screen } from '@/components/Screen';
import { useMode } from '@/providers/ModeProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { kpiTiles, taskRows, trendSummary } from './today-model';
import { KpiGrid, QuickActions, TaskList, TrendCard } from './TodaySections';
import {
  useReportScope,
  useSalesTrend,
  useTasksAndAlerts,
  useTodayKpis,
  useUnreadCount,
} from './use-today';

/**
 * Today: the day's KPIs against yesterday with animated counters, the week's sales trend, what
 * needs attention (orders, claims, stock), quick actions and the push permission card. Pull to
 * refresh reloads every figure.
 */
export function TodayScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const locale = useLocale();
  const describeError = useBusinessErrorMessage();
  const { organizations } = useMode();
  const { organization, branch, can } = useBusinessSession();
  const { reporting } = useBusinessServices();
  const scope = useReportScope();
  const kpis = useTodayKpis();
  const trend = useSalesTrend();
  const tasks = useTasksAndAlerts();
  const unread = useUnreadCount();
  const unreadCount = unread.data?.count ?? 0;
  const canReport = can('report.view');
  const refreshing = kpis.isRefetching || trend.isRefetching || tasks.isRefetching;

  return (
    <Screen
      title={organization.displayName}
      subtitle={scope === null ? t('business.today.allBranches') : (branch?.name ?? undefined)}
      headerRight={
        <View>
          <IconButton
            icon={
              <Ionicons name="notifications-outline" size={22} color={theme.colors.foreground} />
            }
            accessibilityLabel={t('business.today.inbox', { unread: unreadCount })}
            variant="ghost"
            onPress={() => {
              router.push('/manage/notifications');
            }}
            testID="today-inbox"
          />
          {unreadCount > 0 ? (
            <Badge
              label={unreadCount > 99 ? '99+' : String(unreadCount)}
              tone="accent"
              variant="solid"
              size="sm"
              className="absolute -top-1 -right-1"
            />
          ) : null}
        </View>
      }
      refreshing={refreshing}
      onRefresh={() => {
        void kpis.refetch();
        void trend.refetch();
        void tasks.refetch();
        void unread.refetch();
      }}
      testID="today-screen"
    >
      {organizations.length > 1 ? (
        <Button
          variant="outline"
          size="sm"
          label={t('organizations.switch')}
          onPress={() => {
            router.push('/org-switcher');
          }}
        />
      ) : null}
      {reporting === null ? (
        <UnavailableNotice description={t('business.unavailable.reporting')} />
      ) : !canReport ? (
        <UnavailableNotice description={t('business.today.noReportAccess')} />
      ) : (
        <View className="gap-3">
          {kpis.isPending ? <CardGridSkeleton cards={4} /> : null}
          {kpis.isError ? (
            <UnavailableNotice description={describeError(kpis.error).message} />
          ) : null}
          {kpis.data === undefined ? null : <KpiGrid tiles={kpiTiles(kpis.data)} />}
          {trend.data === undefined ? null : (
            <TrendCard {...trendSummary(trend.data)} locale={locale} />
          )}
        </View>
      )}
      {reporting !== null && canReport ? (
        <View className="gap-2">
          <SectionHeader title={t('business.today.attention')} />
          {tasks.data === undefined ? null : <TaskList rows={taskRows(tasks.data)} />}
        </View>
      ) : null}
      <View className="gap-2">
        <SectionHeader title={t('business.today.quickActions')} />
        <QuickActions />
      </View>
      <PushPermissionCard />
    </Screen>
  );
}
