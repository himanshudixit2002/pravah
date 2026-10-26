import { DEFAULT_TIMEZONE } from '@pravah/kernel';
import { asSupabaseLike, createSupabaseTax } from '@pravah/tax';
import { type ModuleRegistration } from './types';

/**
 * Handlers: `tax.invoice-issued`, `tax.invoice-voided`, `tax.credit-note-issued` and
 * `tax.vendor-bill-recorded` maintain the GST ledger. GST periods are Indian, so the period time zone
 * is IST for every organization, as in the web composition.
 */
export const taxRegistration: ModuleRegistration = {
  module: 'tax',
  handlers: (services) =>
    createSupabaseTax({
      client: asSupabaseLike(services.supabase),
      ids: services.platform.ids,
      clock: services.platform.clock,
      logger: services.platform.logger,
      timeZone: DEFAULT_TIMEZONE,
    }).handlers,
};
