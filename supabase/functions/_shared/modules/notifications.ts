import {
  asSupabaseLike,
  createSupabaseNotifications,
  type NotificationsModule,
} from '@pravah/notifications';
import { withLimit } from '../jobs';
import { createWorkerCustomers } from './customers';
import { type ModuleRegistration, type WorkerServices } from './types';

/**
 * notifications on the service role with the channel adapters the environment selects. Segment
 * audiences come from customers; followers (marketplace) and draw participants (engagement) keep
 * the module's empty in-memory lookups until those modules are wired (README, "Wiring status").
 */
function createWorkerNotifications(services: WorkerServices): NotificationsModule {
  return createSupabaseNotifications({
    client: asSupabaseLike(services.supabase),
    ...services.messaging,
    segments: createWorkerCustomers(services).lookups,
    clock: services.platform.clock,
    ids: services.platform.ids,
    logger: services.platform.logger,
  });
}

/**
 * Handlers: the `notifications.*` subscribers (orders, claims, vouchers, draws, invoices, stock,
 * plan limits, logins, announcements, invitations). Jobs: due scheduled sends every minute, digests
 * hourly, Expo push receipts every 15 minutes. Run the jobs from this one schedule only: two
 * overlapping `notification_pending` runs could pick the same due row (notifications LLD).
 */
export const notificationsRegistration: ModuleRegistration = {
  module: 'notifications',
  handlers: (services) => createWorkerNotifications(services).handlers,
  jobs: (services) => [
    {
      name: 'notification_pending',
      module: 'notifications',
      schedule: '* * * * *',
      description:
        'Deliver notifications whose scheduled time arrived (reminders, quiet hours over) and retry failed sends.',
      run: (input, ctx) =>
        createWorkerNotifications(services).useCases.sendPending.execute(withLimit(input), ctx),
    },
    {
      name: 'notification_digests',
      module: 'notifications',
      schedule: '0 * * * *',
      description: 'Group due digest notifications per user into one push per device.',
      run: (input, ctx) =>
        createWorkerNotifications(services).useCases.sendDigests.execute(withLimit(input), ctx),
    },
    {
      name: 'push_receipts',
      module: 'notifications',
      schedule: '*/15 * * * *',
      description: 'Collect Expo push receipts, mark deliveries and retire invalid device tokens.',
      run: (input, ctx) =>
        createWorkerNotifications(services).useCases.processReceipts.execute(withLimit(input), ctx),
    },
  ],
};
