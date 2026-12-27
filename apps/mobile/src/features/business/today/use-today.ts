import { useQuery } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';

/**
 * Today's figures for the whole business when the member sees every branch, for the counter's
 * branch when the member is branch-scoped (reporting refuses organization-wide reads for them).
 */
export function useReportScope(): string | null {
  const { membership, branch } = useBusinessSession();
  return membership.branchIds === null ? null : (branch?.id ?? null);
}

export function useTodayKpis() {
  const { userId, organizationId, actorContext, can } = useBusinessSession();
  const { reporting } = useBusinessServices();
  const scope = useReportScope();
  return useQuery({
    queryKey: [...businessKeys.reporting.today(userId, organizationId, scope), 'kpis'],
    queryFn: () =>
      unwrapAsync(
        requireService(reporting, 'reporting').getDashboardKpis.execute(
          { period: 'today', branchId: scope },
          actorContext(),
        ),
      ),
    enabled: reporting !== null && can('report.view'),
  });
}

export function useSalesTrend() {
  const { userId, organizationId, actorContext, can } = useBusinessSession();
  const { reporting } = useBusinessServices();
  const scope = useReportScope();
  return useQuery({
    queryKey: [...businessKeys.reporting.today(userId, organizationId, scope), 'trend'],
    queryFn: () =>
      unwrapAsync(
        requireService(reporting, 'reporting').getSalesTrend.execute(
          { period: '7d', branchId: scope, granularity: 'day' },
          actorContext(),
        ),
      ),
    enabled: reporting !== null && can('report.view'),
  });
}

export function useTasksAndAlerts() {
  const { userId, organizationId, actorContext, can } = useBusinessSession();
  const { reporting } = useBusinessServices();
  const scope = useReportScope();
  return useQuery({
    queryKey: [...businessKeys.reporting.today(userId, organizationId, scope), 'tasks'],
    queryFn: () =>
      unwrapAsync(
        requireService(reporting, 'reporting').getTasksAndAlerts.execute(
          { branchId: scope },
          actorContext(),
        ),
      ),
    enabled: reporting !== null && can('report.view'),
  });
}

/** Unread inbox items, for the bell on Today (the shell refreshes it when a push arrives). */
export function useUnreadCount() {
  const { userId, actorContext } = useBusinessSession();
  const { notifications } = useBusinessServices();
  return useQuery({
    queryKey: [...businessKeys.inbox(userId), 'unread'],
    queryFn: () => unwrapAsync(notifications.unreadCount.execute({}, actorContext())),
  });
}
