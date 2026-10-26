import { type OrganizationId, type UserId } from '@pravah/kernel';

/**
 * Action names this context records, in the audit vocabulary (ADR-0122: `subject.verb`). The
 * first three equal the `audit.on<Event>` handlers' actions for the sensitive events, which is
 * what lets the in-transaction entry and the handler's entry collapse into one (ADR-0128).
 */
export const ADMIN_ACTIONS = {
  verificationDecided: 'verification.decided',
  organizationSuspended: 'organization.suspended',
  reviewModerated: 'review.moderated',
  organizationReactivated: 'organization.reactivated',
  platformAdminGranted: 'platform_admin.granted',
  platformAdminRevoked: 'platform_admin.revoked',
  settingUpdated: 'platform_setting.updated',
  categoryCreated: 'platform_category.created',
  categoryUpdated: 'platform_category.updated',
  categoriesReordered: 'platform_category.reordered',
  moderationDecided: 'moderation_case.decided',
  riskSignalResolved: 'risk_signal.resolved',
  blocklistEntryAdded: 'blocklist_entry.added',
  blocklistEntryRemoved: 'blocklist_entry.removed',
  outboxEventRetried: 'outbox_event.retried',
  planOverridden: 'plan.overridden',
  impersonationStarted: 'platform.impersonation.started',
  impersonationEnded: 'platform.impersonation.ended',
  impersonationAction: 'platform.impersonation.action',
} as const;
export type AdminActionName = (typeof ADMIN_ACTIONS)[keyof typeof ADMIN_ACTIONS];

/**
 * One row of `platform_admin_actions`: the console's fast "what did admins do" view, written in
 * the same transaction as the change and its audit entry. Append-only.
 */
export interface PlatformAdminAction {
  readonly id: string;
  readonly adminUserId: UserId;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly organizationId: OrganizationId | null;
  readonly details: Readonly<Record<string, unknown>>;
  readonly correlationId: string | null;
  readonly auditEntryId: string | null;
  readonly at: Date;
}

export interface AdminActionFilter {
  readonly adminUserId?: UserId | undefined;
  readonly organizationId?: OrganizationId | undefined;
  readonly actionPrefix?: string | undefined;
}

/** What a use case hands to `AdminActionLog.record` for changes made through another module. */
export interface NewAdminAction {
  readonly action: AdminActionName;
  readonly targetType: string;
  readonly targetId: string;
  readonly organizationId: OrganizationId | null;
  readonly details: Readonly<Record<string, unknown>>;
}

/** A platform admin (`platform_admins` row) with the contact the console shows. */
export interface PlatformAdminMember {
  readonly userId: UserId;
  readonly grantedBy: UserId | null;
  readonly grantedAt: Date;
  readonly displayName: string | null;
  readonly email: string | null;
}
