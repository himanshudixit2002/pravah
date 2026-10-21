# NEEDS (files module)

Things this module needed from outside its allowed file list, with the local workaround applied.

## 2. `packages/kernel` `LIMIT_KEYS`: no storage limit key

The brief asks for a `StorageQuotaPolicy` with a 2 GB default and a hook for `EntitlementService`.
`LIMIT_KEYS` has no `storage_bytes` entry, so the policy cannot ask the entitlement service yet.
`createStorageQuotaPolicy({ resolve })` is the hook; tagged `TODO(later-storage-quota-entitlement)`.
