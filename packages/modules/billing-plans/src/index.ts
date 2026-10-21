/**
 * @pravah/billing-plans public API. Other modules import only from this file.
 *
 * Plans as data (features + limits), one subscription per organization with trials, proration,
 * scheduled downgrades, renewals and dunning, usage meters, the `EntitlementService` every module
 * gates on, upgrade prompts, and platform invoices settled by the payments module.
 */
export const MODULE_NAME = 'billing-plans' as const;

// Domain: entities, value objects, state machines, errors and ports.
export * from './domain';

// Contracts: Zod schemas and DTOs that cross process boundaries.
export * from './contracts';

// Application: use cases, queries and event handlers.
export * from './application';

// Infrastructure: in-memory and Supabase adapters plus the composition helpers.
export * from './infrastructure';
