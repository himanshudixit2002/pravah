import 'server-only';
import { type BranchDto, type OrganizationDto, type SettingsDto, type VerificationRequestDto } from '@pravah/organizations';
import { INDIAN_STATE_CODES } from '@pravah/tax';
import { getMessages } from 'next-intl/server';
import { tenantQuery } from '@/server/query';
import { combine, requireOrgPermission } from '../shared/server';
import { latestVerificationRequest } from '../verification/latest-verification';

export interface CompanyPageData {
  readonly orgSlug: string;
  readonly organization: OrganizationDto;
  readonly settings: SettingsDto;
  readonly defaultBranch: BranchDto | null;
  readonly verification: VerificationRequestDto | null;
  readonly timeZone: string;
}

/** The company page (`organization.manage`): profile, delivery settings, main branch, badge. */
export async function loadCompanyPage(orgSlug: string): Promise<CompanyPageData> {
  const actor = await requireOrgPermission(orgSlug, 'organization.manage');
  const [data, verification] = await Promise.all([
    tenantQuery(orgSlug, async ({ container, ctx }) => {
      const { queries } = container.organizations;
      const [organization, settings, branches] = await Promise.all([
        queries.getOrganization.execute(ctx),
        queries.getSettings.execute(ctx),
        queries.listBranches.execute(ctx),
      ]);
      return combine({ organization, settings, branches });
    }),
    latestVerificationRequest(actor.organization.id),
  ]);
  return {
    orgSlug,
    organization: data.organization,
    settings: data.settings,
    defaultBranch: data.branches.find((branch) => branch.isDefault) ?? null,
    verification,
    timeZone: data.settings.locale.timezone,
  };
}

export interface BranchesPageData {
  readonly orgSlug: string;
  readonly branches: readonly BranchDto[];
  readonly stateOptions: readonly { readonly value: string; readonly label: string }[];
  readonly stateNames: Readonly<Record<string, string>>;
  readonly timeZone: string;
}

/** Every branch, active or not, with the state list the form needs. */
export async function loadBranchesPage(orgSlug: string): Promise<BranchesPageData> {
  const actor = await requireOrgPermission(orgSlug, 'organization.manage');
  const [branches, messages] = await Promise.all([
    tenantQuery(orgSlug, ({ container, ctx }) =>
      container.organizations.queries.listBranches.execute(ctx, { includeInactive: true }),
    ),
    getMessages(),
  ]);
  const translated: Readonly<Record<string, string | undefined>> = messages.dashboard.company.states;
  const codes = Object.keys(INDIAN_STATE_CODES).sort();
  return {
    orgSlug,
    branches: [...branches].sort(
      (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name),
    ),
    stateOptions: codes.map((code) => ({
      value: code,
      label: `${code} · ${translated[code] ?? INDIAN_STATE_CODES[code] ?? code}`,
    })),
    stateNames: Object.fromEntries(codes.map((code) => [code, INDIAN_STATE_CODES[code] ?? code])),
    timeZone: actor.organization.timezone,
  };
}
