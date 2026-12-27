import {
  type DataExportJobDto,
  type MfaFactorDto,
  type ProfileDto,
  type SessionDto,
} from '@pravah/identity-access';

/** The settings page's sections, one per `?tab=` value (profile is the default). */
export const SETTINGS_TABS = ['profile', 'security', 'businesses', 'privacy'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function settingsTabFrom(value: unknown): SettingsTab {
  return SETTINGS_TABS.find((tab) => tab === value) ?? 'profile';
}

const DAY_MS = 86_400_000;

/** This device first, then other active sessions by most recent use, revoked ones last. */
export function orderSessions(sessions: readonly SessionDto[]): SessionDto[] {
  const rank = (session: SessionDto) => (session.isCurrent ? 0 : session.status === 'active' ? 1 : 2);
  return [...sessions].sort(
    (a, b) => rank(a) - rank(b) || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
  );
}

/** Active sessions other than this one: what "Sign out other devices" would end. */
export function otherActiveSessions(sessions: readonly SessionDto[]): number {
  return sessions.filter((session) => session.status === 'active' && !session.isCurrent).length;
}

export interface TwoFactorState {
  /** A verified authenticator app guards every sign-in. */
  readonly enabled: boolean;
  readonly verified: readonly MfaFactorDto[];
  /** Started but never confirmed (an abandoned setup); removable so a new setup can start. */
  readonly pending: readonly MfaFactorDto[];
}

export function twoFactorState(factors: readonly MfaFactorDto[]): TwoFactorState {
  const totp = factors.filter((factor) => factor.type === 'totp');
  const verified = totp.filter((factor) => factor.status === 'verified');
  return {
    enabled: verified.length > 0,
    verified,
    pending: totp.filter((factor) => factor.status === 'unverified'),
  };
}

export type DataExportView =
  | { readonly kind: 'none' }
  | { readonly kind: 'pending'; readonly job: DataExportJobDto }
  | { readonly kind: 'ready'; readonly job: DataExportJobDto & { readonly fileId: string } }
  | { readonly kind: 'failed'; readonly job: DataExportJobDto };

/** The newest export request decides what the privacy section shows. */
export function latestDataExport(jobs: readonly DataExportJobDto[]): DataExportView {
  const [job] = [...jobs].sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
  if (!job) return { kind: 'none' };
  if (job.status === 'queued' || job.status === 'running') return { kind: 'pending', job };
  if (job.status === 'done' && job.fileId !== null) {
    return { kind: 'ready', job: { ...job, fileId: job.fileId } };
  }
  return { kind: 'failed', job };
}

/** Only one export can be in flight per account (the module returns the pending one anyway). */
export function canRequestDataExport(view: DataExportView): boolean {
  return view.kind !== 'pending';
}

export interface DeletionView {
  readonly scheduled: boolean;
  readonly scheduledFor: string | null;
  /** Whole days left to change one's mind (0 on the last day). */
  readonly daysLeft: number | null;
}

export function deletionView(profile: ProfileDto, now: Date): DeletionView {
  if (profile.status !== 'deletion_scheduled' || profile.deletionScheduledFor === null) {
    return { scheduled: false, scheduledFor: null, daysLeft: null };
  }
  const remaining = Date.parse(profile.deletionScheduledFor) - now.getTime();
  return {
    scheduled: true,
    scheduledFor: profile.deletionScheduledFor,
    daysLeft: Math.max(0, Math.floor(remaining / DAY_MS)),
  };
}

/** Which of the customer's own contacts are verified (they sign in with, or linked with). */
export interface VerifiedContactView {
  readonly type: 'phone' | 'email';
  readonly masked: string;
}

/** One device row, with its dates already formatted in the customer's zone and language. */
export interface SessionRowView {
  readonly id: string;
  readonly device: string | null;
  readonly platform: SessionDto['platform'];
  readonly ipAddress: string | null;
  readonly isCurrent: boolean;
  readonly lastActive: string;
  readonly signedInOn: string;
}

export function toSessionRows(
  sessions: readonly SessionDto[],
  format: { relative(value: string): string; date(value: string): string },
): SessionRowView[] {
  return orderSessions(sessions)
    .filter((session) => session.status === 'active')
    .map((session) => ({
      id: session.id,
      device: session.deviceLabel,
      platform: session.platform,
      ipAddress: session.ipAddress,
      isCurrent: session.isCurrent,
      lastActive: format.relative(session.lastSeenAt),
      signedInOn: format.date(session.createdAt),
    }));
}
