import { isUuid } from '@pravah/kernel';
import { type OrganizationSummaryDto } from '@pravah/organizations';
import { readJson, writeJson, type KeyValueStorage } from './key-value-storage';
import { STORAGE_KEYS } from './storage-keys';

/** Customer mode for everyone; business mode for people who belong to an organization. */
export type AppMode = 'customer' | 'business';

/** What the person last chose, persisted across launches. */
export interface ModePreference {
  readonly mode: AppMode;
  readonly organizationId: string | null;
}

export interface ResolvedMode {
  readonly mode: AppMode;
  /** The organization business mode acts for; null in customer mode. */
  readonly organization: OrganizationSummaryDto | null;
}

/** Organizations business mode can open: closed ones keep their history but take no new work. */
export function selectableOrganizations(
  organizations: readonly OrganizationSummaryDto[],
): readonly OrganizationSummaryDto[] {
  return organizations.filter((organization) => organization.status !== 'closed');
}

/**
 * Applies the saved choice to the memberships the server returned: business mode needs at least
 * one open organization, and a remembered organization the person has left falls back to the
 * first one they still belong to.
 */
export function resolveMode(
  preference: ModePreference | null,
  organizations: readonly OrganizationSummaryDto[],
): ResolvedMode {
  const open = selectableOrganizations(organizations);
  if (preference?.mode !== 'business' || open.length === 0) {
    return { mode: 'customer', organization: null };
  }
  const remembered = open.find(
    (organization) => organization.organizationId === preference.organizationId,
  );
  return { mode: 'business', organization: remembered ?? open[0] ?? null };
}

function isModePreference(value: unknown): value is ModePreference {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<ModePreference>;
  return (
    (candidate.mode === 'customer' || candidate.mode === 'business') &&
    (candidate.organizationId === null || isUuid(candidate.organizationId))
  );
}

export async function readModePreference(storage: KeyValueStorage): Promise<ModePreference | null> {
  const stored = await readJson(storage, STORAGE_KEYS.mode);
  return isModePreference(stored) ? stored : null;
}

export function writeModePreference(
  storage: KeyValueStorage,
  preference: ModePreference,
): Promise<void> {
  return writeJson(storage, STORAGE_KEYS.mode, preference);
}
