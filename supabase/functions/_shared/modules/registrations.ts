import { accountingRegistration } from './accounting';
import { auditRegistration } from './audit';
import { billingPlansRegistration } from './billing-plans';
import { customersRegistration } from './customers';
import { filesRegistration } from './files';
import { identityAccessRegistration } from './identity-access';
import { inventoryRegistration } from './inventory';
import { marketplaceRegistration } from './marketplace';
import { notificationsRegistration } from './notifications';
import { organizationsRegistration } from './organizations';
import { platformAdminRegistration } from './platform-admin';
import { purchasingRegistration } from './purchasing';
import { reportingRegistration } from './reporting';
import { taxRegistration } from './tax';
import { type ModuleRegistration } from './types';

/**
 * Every module wired into the Edge Functions. Wiring a finished module means adding its registry
 * file next to this one, one line here, and its `@pravah/<module>` entry in `deno.json`,
 * `tsconfig.json` and `vitest.config.ts`. catalog consumes no events and runs no jobs, so it has no
 * entry; the modules still to wire are listed in supabase/functions/README.md ("Wiring status").
 */
export const MODULE_REGISTRATIONS: readonly ModuleRegistration[] = [
  identityAccessRegistration,
  organizationsRegistration,
  billingPlansRegistration,
  filesRegistration,
  auditRegistration,
  notificationsRegistration,
  customersRegistration,
  taxRegistration,
  reportingRegistration,
  accountingRegistration,
  inventoryRegistration,
  platformAdminRegistration,
  purchasingRegistration,
  marketplaceRegistration,
];
