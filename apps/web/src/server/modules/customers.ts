import {
  asSupabaseLike,
  createSupabaseCustomers,
  MockContactVerificationSender,
  type CustomersModule,
} from '@pravah/customers';
import { type Platform } from '../platform';
import { type RequestClients } from './types';

/**
 * customers on the user client (RLS: members see their organization's CRM, customers see their own
 * links). The service client serves exactly the two writes whose inputs a user must not choose:
 * storing a link code's hash and linking from an invoice QR (ADR-0074). Link codes go out through
 * the module's mock sender until an SMS/email provider is wired (created per request, so its
 * in-memory record never grows in a long-running server).
 */
export function wireCustomers(clients: RequestClients, platform: Platform): CustomersModule {
  return createSupabaseCustomers({
    client: asSupabaseLike(clients.user),
    serviceClient: asSupabaseLike(clients.service),
    sender: new MockContactVerificationSender(),
    ids: platform.ids,
    random: platform.random,
  });
}
