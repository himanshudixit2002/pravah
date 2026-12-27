import 'server-only';
import { maskContact, type LinkedBusinessDto } from '@pravah/customers';
import {
  type MfaFactorDto,
  type PreferencesDto,
  type ProfileDto,
  type SessionDto,
} from '@pravah/identity-access';
import { ok, requireActor, type AsyncResult } from '@pravah/kernel';
import { type UserScope } from '@/server/query';
import { latestDataExport, type DataExportView, type VerifiedContactView } from '../model';

/**
 * The reads behind each settings tab. Every tab loads only what it shows, its queries in parallel,
 * all through the signed-in customer's RLS session.
 */

export interface ProfileTabData {
  readonly profile: ProfileDto;
  readonly preferences: PreferencesDto;
  /** Public avatar URL (avatars are public files), or null without one. */
  readonly avatarUrl: string | null;
}

export interface SecurityTabData {
  readonly sessions: readonly SessionDto[];
  readonly factors: readonly MfaFactorDto[];
  /** The sign-in contact, for the password section's explanation. */
  readonly signInEmail: string | null;
}

export interface BusinessesTabData {
  readonly linked: readonly LinkedBusinessDto[];
  readonly contacts: readonly VerifiedContactView[];
}

export interface PrivacyTabData {
  readonly profile: ProfileDto;
  readonly dataExport: DataExportView;
  /** A short-lived signed link to the finished archive, when there is one and it can be signed. */
  readonly downloadUrl: string | null;
}

const AVATAR_TRANSFORM = { width: 192, height: 192, resize: 'cover' } as const;
const EXPORT_LINK_SECONDS = 10 * 60;
const EXPORT_HISTORY = 5;

export async function loadProfileTab({ container, ctx }: UserScope): AsyncResult<ProfileTabData> {
  const { identity, files } = container;
  const [profile, preferences] = await Promise.all([
    identity.module.getProfile.execute({}, ctx),
    identity.module.getPreferences.execute({}, ctx),
  ]);
  if (!profile.ok) return profile;
  if (!preferences.ok) return preferences;
  const avatarId = profile.value.avatarFileId;
  const avatar = avatarId
    ? await files.getFileUrl.execute({ fileId: avatarId, transform: AVATAR_TRANSFORM }, ctx)
    : null;
  return ok({
    profile: profile.value,
    preferences: preferences.value,
    // A missing or not-yet-ready avatar file must not break the page: the initials show instead.
    avatarUrl: avatar?.ok ? avatar.value.url : null,
  });
}

export async function loadSecurityTab({
  container,
  ctx,
  actor,
}: UserScope): AsyncResult<SecurityTabData> {
  const { identity } = container;
  const [sessions, factors] = await Promise.all([
    identity.module.listSessions.execute(
      { includeRevoked: false, currentSupabaseSessionId: actor.session?.sessionId ?? null },
      ctx,
    ),
    identity.module.auth.listMfaFactors.execute({}, ctx),
  ]);
  if (!sessions.ok) return sessions;
  if (!factors.ok) return factors;
  return ok({
    sessions: sessions.value,
    factors: factors.value,
    signInEmail: actor.session?.user.email ?? null,
  });
}

export async function loadBusinessesTab({
  container,
  ctx,
}: UserScope): AsyncResult<BusinessesTabData> {
  const user = requireActor(ctx);
  if (!user.ok) return user;
  const { customers } = container;
  const [linked, contacts] = await Promise.all([
    customers.useCases.listMyLinkedBusinesses.execute({}, ctx),
    // The module has no use case for this read yet; its repository is RLS-bound to the user.
    customers.deps.links.listVerifiedContacts(user.value),
  ]);
  if (!linked.ok) return linked;
  if (!contacts.ok) return contacts;
  return ok({
    linked: [...linked.value].sort((a, b) => a.organizationName.localeCompare(b.organizationName)),
    contacts: contacts.value.map((contact) => ({
      type: contact.type,
      masked: maskContact(contact),
    })),
  });
}

export async function loadPrivacyTab({ container, ctx }: UserScope): AsyncResult<PrivacyTabData> {
  const { identity, files } = container;
  const [profile, jobs] = await Promise.all([
    identity.module.getProfile.execute({}, ctx),
    identity.module.listDataExportJobs.execute({ limit: EXPORT_HISTORY }, ctx),
  ]);
  if (!profile.ok) return profile;
  if (!jobs.ok) return jobs;
  const dataExport = latestDataExport(jobs.value);
  const link =
    dataExport.kind === 'ready'
      ? await files.getFileUrl.execute(
          { fileId: dataExport.job.fileId, expiresInSeconds: EXPORT_LINK_SECONDS },
          ctx,
        )
      : null;
  return ok({ profile: profile.value, dataExport, downloadUrl: link?.ok ? link.value.url : null });
}
