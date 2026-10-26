# NEEDS (files module)

Things this module needed from outside its allowed file list, with the local workaround applied.

## 1. `packages/kernel` `LIMIT_KEYS`: no storage limit key

The brief asks for a `StorageQuotaPolicy` with a 2 GB default and a hook for `EntitlementService`.
`LIMIT_KEYS` has no storage entry, so the policy cannot ask the entitlement service yet, and
`public.plan_limits.max_value` is an `integer`, so a byte limit of 2 GB would not fit (a storage limit
would have to be stored in megabytes). `createStorageQuotaPolicy({ resolve })` is the hook in
TypeScript and `app.files_quota_limit` the one in SQL; both are tagged
`TODO(later-storage-quota-entitlement)` and must read the same limit once it exists.

## 2. `packages/kernel`: no service-context predicate

`ActorContext` documents `permissions: '*'` for "owners and the service role" but offers no helper that
tells the service role (workers, Edge Functions) apart. `isServiceContext` in
`src/application/access.ts` applies the convention `billing-plans` and `accounting` also use: no actor
and every permission. A kernel helper would let every module share one definition.
