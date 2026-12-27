import 'server-only';
import { hasPermission, ok } from '@pravah/kernel';
import { CLOSURE_GRACE_DAYS } from '@pravah/organizations';
import { INDIAN_STATE_CODES } from '@pravah/tax';
import { getTranslations } from 'next-intl/server';
import { combine, requireOrgPermission } from '@/features/company/shared/server';
import { getPublicFileUrl, tenantQuery } from '@/server/query';
import { type Messages } from '@/i18n/messages';
import { type SettingsViewProps } from '../components/settings-view';
import { fiscalYearLabel } from '../series-preview';

const DAY_MS = 86_400_000;

type StateKey = keyof Messages['dashboard']['company']['states'];

/** The slice of the `dashboard.company.states` translator the loader needs. */
interface StateTranslator {
  (key: StateKey): string;
  has(key: string): boolean;
}

function timeZoneList(current: string): string[] {
  const zones = new Set(Intl.supportedValuesOf('timeZone'));
  zones.add('UTC');
  zones.add(current);
  return [...zones].sort();
}

/**
 * Everything the settings page shows, read in parallel for an `organization.manage` member:
 * the settings row, the organization (brand, closure state), the member's own notification
 * preferences, plus the option lists the forms need.
 */
export async function loadSettingsPage(orgSlug: string): Promise<SettingsViewProps> {
  const actor = await requireOrgPermission(orgSlug, 'organization.manage');
  const [data, tStates] = await Promise.all([
    tenantQuery(orgSlug, async ({ container, ctx }) => {
      const [settings, organization, preferences] = await Promise.all([
        container.organizations.queries.getSettings.execute(ctx),
        container.organizations.queries.getOrganization.execute(ctx),
        container.notifications.queries.getPreferences.execute({}, ctx),
      ]);
      const combined = combine({ settings, organization, preferences });
      return combined.ok ? ok({ ...combined.value, now: container.platform.clock.now() }) : combined;
    }),
    getTranslations('dashboard.company.states') as Promise<StateTranslator>,
  ]);
  const { settings, organization, preferences, now } = data;
  const logo = organization.logoFileId ? await getPublicFileUrl(organization.logoFileId) : null;
  const timeZone = settings.locale.timezone;
  const closureStart = organization.closureRequestedAt
    ? new Date(organization.closureRequestedAt).getTime()
    : null;

  return {
    orgSlug,
    settings,
    preferences: preferences.preferences,
    fiscalYear: fiscalYearLabel(now, settings.fiscal.startMonth, timeZone),
    now: now.toISOString(),
    stateOptions: Object.keys(INDIAN_STATE_CODES)
      .sort()
      .map((code) => ({
        value: code,
        label: `${code} · ${tStates.has(code) ? tStates(code as StateKey) : (INDIAN_STATE_CODES[code] ?? code)}`,
      })),
    timeZones: timeZoneList(timeZone),
    brand: {
      version: organization.version,
      brandColor: organization.brandColor,
      logoFileId: organization.logoFileId,
      logoUrl: logo?.url ?? null,
    },
    closure: {
      organizationName: organization.displayName,
      timeZone,
      scheduledFor:
        closureStart === null
          ? null
          : new Date(closureStart + CLOSURE_GRACE_DAYS * DAY_MS).toISOString(),
      graceDays: CLOSURE_GRACE_DAYS,
      canClose: hasPermission(actor.ctx, 'organization.close'),
    },
    canExportAudit: hasPermission(actor.ctx, 'audit.view'),
  };
}
