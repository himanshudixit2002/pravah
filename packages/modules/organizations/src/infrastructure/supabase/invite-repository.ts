import { type SupabaseClient } from '@supabase/supabase-js';
import {
  asId,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { Invite, type UserContact } from '../../domain/invite';
import { Membership } from '../../domain/membership';
import { type AcceptedInvite, type InviteRepository } from '../../domain/ports';
import { count, mapSupabaseError, many, one, run } from './client';
import {
  InviteRowSchema,
  MembershipRowSchema,
  RoleRowSchema,
  toInviteProps,
  toMembershipProps,
} from './rows';

const TABLE = 'organization_invites';

export class SupabaseInviteRepository implements InviteRepository {
  constructor(
    private readonly supabase: SupabaseClient,
    private readonly clock: Clock,
  ) {}

  /**
   * `org_invite_member` generates the accept token itself (a caller-chosen token could be guessable),
   * so the aggregate's token is not sent; the returned row carries the stored one.
   */
  async create(invite: Invite): AsyncResult<Invite> {
    const p = invite.props;
    const row = await one(
      this.supabase.rpc('org_invite_member', {
        p_id: p.id,
        p_org: p.organizationId,
        p_email: p.email,
        p_phone: p.phone,
        p_role_id: p.roleId,
        p_branch_ids: p.branchIds === null ? null : [...p.branchIds],
        p_expires_at: p.expiresAt.toISOString(),
      }),
      InviteRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_invite_member returned no row' }));
    return ok(Invite.rehydrate(toInviteProps(row.value)));
  }

  async findById(organizationId: OrganizationId, id: string): AsyncResult<Invite | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      InviteRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Invite.rehydrate(toInviteProps(row.value)));
  }

  /** Readable only by team managers under RLS; invitees redeem through `accept`. */
  async findByToken(token: string): AsyncResult<Invite | null> {
    const row = await one(
      this.supabase.from(TABLE).select('*').eq('token', token).maybeSingle(),
      InviteRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Invite.rehydrate(toInviteProps(row.value)));
  }

  async listPending(organizationId: OrganizationId): AsyncResult<readonly Invite[]> {
    const rows = await many(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('organization_id', organizationId)
        .eq('status', 'pending')
        .gte('expires_at', this.clock.now().toISOString())
        .order('created_at', { ascending: false }),
      InviteRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Invite.rehydrate(toInviteProps(r))));
  }

  async hasPendingFor(organizationId: OrganizationId, contact: UserContact): AsyncResult<boolean> {
    for (const [column, value] of [
      ['email', contact.email],
      ['phone', contact.phone],
    ] as const) {
      if (value === null) continue;
      const n = await count(
        this.supabase
          .from(TABLE)
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .eq('status', 'pending')
          .gte('expires_at', this.clock.now().toISOString())
          .eq(column, value),
      );
      if (!n.ok) return n;
      if (n.value > 0) return ok(true);
    }
    return ok(false);
  }

  /** Foundation `accept_invite` does the atomic work; we then read the membership it produced. */
  async accept(token: string, userId: UserId): AsyncResult<AcceptedInvite> {
    const { data, error } = await run(this.supabase.rpc('accept_invite', { p_token: token }));
    if (error) return err(mapSupabaseError(error));
    if (typeof data !== 'string') return err(OrganizationErrors.InviteInvalid());
    const organizationId = asId<'OrganizationId'>(data) as OrganizationId;
    const membership = await one(
      this.supabase
        .from('organization_members')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('user_id', userId)
        .maybeSingle(),
      MembershipRowSchema,
    );
    if (!membership.ok) return membership;
    if (membership.value === null)
      return err(OrganizationErrors.MemberNotFound({ organizationId, userId }));
    const role = await one(
      this.supabase.from('roles').select('*').eq('id', membership.value.role_id).maybeSingle(),
      RoleRowSchema,
    );
    if (!role.ok) return role;
    if (role.value === null)
      return err(OrganizationErrors.RoleNotFound({ roleId: membership.value.role_id }));
    return ok({
      organizationId,
      membership: Membership.rehydrate(toMembershipProps(membership.value)),
      roleKey: role.value.key,
    });
  }

  async save(invite: Invite): AsyncResult<Invite> {
    const p = invite.props;
    const row = await one(
      this.supabase
        .from(TABLE)
        .update({ status: p.status })
        .eq('id', p.id)
        .eq('organization_id', p.organizationId)
        .select('*')
        .maybeSingle(),
      InviteRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return err(OrganizationErrors.InviteNotFound({ inviteId: p.id }));
    return ok(Invite.rehydrate(toInviteProps(row.value)));
  }
}
