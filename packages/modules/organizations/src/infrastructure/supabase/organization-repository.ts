import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { Branch } from '../../domain/branch';
import { Organization } from '../../domain/organization';
import {
  type OrganizationCreation,
  type OrganizationDraft,
  type OrganizationRepository,
  type OrganizationSummary,
  type PublicProfile,
} from '../../domain/ports';
import { exactlyOne, many, mapSupabaseError, one, parseRow, run } from './client';
import {
  CreationRowSchema,
  OrganizationRowSchema,
  PublicProfileRowSchema,
  SummaryRowSchema,
  toBranchProps,
  toOrganizationProps,
  toOrganizationUpdate,
  toPublicProfile,
  toSettingsJson,
  toSummary,
} from './rows';

const TABLE = 'organizations';

export class SupabaseOrganizationRepository implements OrganizationRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async create(draft: OrganizationDraft): AsyncResult<OrganizationCreation> {
    const row = await one(
      this.supabase.rpc('org_create_organization', {
        p_display_name: draft.displayName,
        p_slug: draft.slug,
        p_plan_code: draft.planCode,
        p_business_type: draft.businessType,
        p_category_keys: [...draft.categoryKeys],
        p_legal_name: draft.legalName,
        p_timezone: draft.timezone,
        p_state_code: draft.stateCode,
        p_settings: toSettingsJson(draft.settings),
        p_onboarding_steps: [...draft.onboardingStepKeys],
      }),
      CreationRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_create_organization returned no row' }));
    return ok({
      organization: Organization.rehydrate(toOrganizationProps(row.value.organization)),
      defaultBranch: Branch.rehydrate(toBranchProps(row.value.branch)),
    });
  }

  async findById(id: OrganizationId): AsyncResult<Organization | null> {
    const row = await one(
      this.supabase.from(TABLE).select('*').eq('id', id).is('deleted_at', null).maybeSingle(),
      OrganizationRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Organization.rehydrate(toOrganizationProps(row.value)));
  }

  async findBySlug(slug: string): AsyncResult<Organization | null> {
    const row = await one(
      this.supabase.from(TABLE).select('*').eq('slug', slug).is('deleted_at', null).maybeSingle(),
      OrganizationRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Organization.rehydrate(toOrganizationProps(row.value)));
  }

  /** RLS hides other tenants' rows, so availability is answered by a security-definer function. */
  async slugExists(slug: string): AsyncResult<boolean> {
    const { data, error } = await run(this.supabase.rpc('org_slug_available', { p_slug: slug }));
    if (error) return err(mapSupabaseError(error));
    return ok(data === false);
  }

  async save(organization: Organization): AsyncResult<Organization> {
    const row = await exactlyOne(
      this.supabase
        .from(TABLE)
        .update(toOrganizationUpdate(organization.props))
        .eq('id', organization.id)
        .eq('version', organization.version)
        .select('*')
        .maybeSingle(),
      OrganizationRowSchema,
      { record: 'organization', expected: organization.version },
    );
    if (!row.ok) return row;
    return ok(Organization.rehydrate(toOrganizationProps(row.value)));
  }

  markVerified(id: OrganizationId, at: Date): AsyncResult<Organization> {
    return this.setViaFunction('org_set_verified', { p_org: id, p_at: at.toISOString() });
  }

  setPlanCode(id: OrganizationId, planCode: string): AsyncResult<Organization> {
    return this.setViaFunction('org_set_plan_code', { p_org: id, p_plan_code: planCode });
  }

  /**
   * The lifecycle columns are protected from PostgREST writes (`app.org_protect_columns`), so the
   * consumed-event handlers go through service-role functions that return the updated row.
   */
  private async setViaFunction(
    fn: 'org_set_verified' | 'org_set_plan_code',
    args: Readonly<Record<string, unknown>>,
  ): AsyncResult<Organization> {
    const row = await one(this.supabase.rpc(fn, args), OrganizationRowSchema);
    if (!row.ok) return row;
    if (row.value === null) return err(mapSupabaseError({ message: `${fn} returned no row` }));
    return ok(Organization.rehydrate(toOrganizationProps(row.value)));
  }

  async listForUser(userId: UserId): AsyncResult<readonly OrganizationSummary[]> {
    const rows = await many(
      this.supabase
        .from('organization_members')
        .select(
          'id, organization_id, roles!inner(key), organizations!inner(id, slug, display_name, logo_file_id, status, plan_code, deleted_at)',
        )
        .eq('user_id', userId)
        .eq('status', 'active'),
      SummaryRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value
        .filter((r) => r.organizations.deleted_at === null)
        .map(toSummary)
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    );
  }

  async getPublicProfile(slug: string): AsyncResult<PublicProfile | null> {
    const { data, error } = await run(this.supabase.rpc('org_public_profile', { p_slug: slug }));
    if (error) return err(mapSupabaseError(error));
    if (data === null) return ok(null);
    const row = parseRow(PublicProfileRowSchema, data);
    return row.ok ? ok(toPublicProfile(row.value)) : row;
  }
}
