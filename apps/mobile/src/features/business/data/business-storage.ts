import { readJson, writeJson, type KeyValueStorage } from '@/lib/key-value-storage';

/**
 * AsyncStorage keys business mode writes. Values are grouped by user (and organization), so a
 * shared counter phone never shows one cashier's held bills or branch choice to another, and the
 * business layout wipes both keys when the person signs out (`clearBusinessStorage`).
 */
export const BUSINESS_STORAGE_KEYS = {
  /** `{ [userId]: { [organizationId]: branchId } }`: the branch the counter works for. */
  branch: 'pravah.business.branch.v1',
  /** `{ [userId]: { [scope]: HeldCart[] } }`: bills parked at the counter (see `held-carts.ts`). */
  heldCarts: 'pravah.business.held-carts.v1',
} as const;

export type BusinessStorageKey = (typeof BUSINESS_STORAGE_KEYS)[keyof typeof BUSINESS_STORAGE_KEYS];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The slice of a per-user map that belongs to `userId` (empty when absent or corrupt). */
export async function readUserSlice(
  storage: KeyValueStorage,
  key: BusinessStorageKey,
  userId: string,
): Promise<Record<string, unknown>> {
  const stored = await readJson(storage, key);
  if (!isRecord(stored)) return {};
  const slice = stored[userId];
  return isRecord(slice) ? slice : {};
}

/** Replaces `userId`'s slice and keeps the other users' slices as they were. */
export async function writeUserSlice(
  storage: KeyValueStorage,
  key: BusinessStorageKey,
  userId: string,
  slice: Record<string, unknown>,
): Promise<void> {
  const stored = await readJson(storage, key);
  const all = isRecord(stored) ? stored : {};
  await writeJson(storage, key, { ...all, [userId]: slice });
}

/** Runs as a sign-out task while business mode is open: nothing of this user stays behind. */
export async function clearBusinessStorage(storage: KeyValueStorage): Promise<void> {
  await Promise.all(Object.values(BUSINESS_STORAGE_KEYS).map((key) => storage.removeItem(key)));
}
