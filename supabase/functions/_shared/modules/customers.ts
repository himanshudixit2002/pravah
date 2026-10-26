import {
  asSupabaseLike,
  createSupabaseCustomers,
  type ContactVerificationSender,
  type CustomersModule,
} from '@pravah/customers';
import { CommonErrors, err } from '@pravah/kernel';
import { type ModuleRegistration, type WorkerServices } from './types';

/**
 * Link codes are sent by the apps' own composition (ADR-0074); the worker only records sales facts
 * and answers lookups, so its composition refuses to send instead of silently pretending to.
 */
const workerRefusesLinkCodes: ContactVerificationSender = {
  sendOtp: () =>
    Promise.resolve(
      err(CommonErrors.Forbidden({ reason: 'link codes are sent by the apps, not the worker' })),
    ),
};

/** customers on the service role, passed as both clients as its factory asks of workers. */
export function createWorkerCustomers(services: WorkerServices): CustomersModule {
  const client = asSupabaseLike(services.supabase);
  return createSupabaseCustomers({
    client,
    serviceClient: client,
    sender: workerRefusesLinkCodes,
    ids: services.platform.ids,
    random: services.platform.random,
  });
}

/**
 * Handlers: `customers.stats.*` keep `customer_stats` and invoice balances in step with
 * `InvoiceIssued`, `InvoicePaymentRecorded`, `InvoicePaid`, `InvoiceVoided` and `CreditNoteIssued`.
 * Its `lookups` also back notifications' segment audiences (see `notifications.ts`).
 */
export const customersRegistration: ModuleRegistration = {
  module: 'customers',
  handlers: (services) => createWorkerCustomers(services).handlers,
};
