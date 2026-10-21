import {
  type AuthSession,
  type AuthUser,
  type MfaFactor,
  type TotpEnrollment,
} from '../domain/auth';
import { type DataExportJob } from '../domain/data-export-job';
import { type UserPreferences } from '../domain/preferences';
import { type UserProfile } from '../domain/user-profile';
import { type UserSession } from '../domain/user-session';
import {
  type AuthSessionDto,
  type AuthUserDto,
  type MfaFactorDto,
  type TotpEnrollmentDto,
} from './auth';
import { type DataExportJobDto } from './data-export';
import { type PreferencesDto, type ProfileDto } from './profile';
import { type SessionDto } from './sessions';

const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

export function toPreferencesDto(preferences: UserPreferences): PreferencesDto {
  return { ...preferences };
}

export function toProfileDto(profile: UserProfile): ProfileDto {
  const p = profile.props;
  return {
    id: p.id,
    displayName: p.displayName,
    avatarFileId: p.avatarFileId,
    email: p.email,
    phone: p.phone,
    emailVerifiedAt: iso(p.emailVerifiedAt),
    phoneVerifiedAt: iso(p.phoneVerifiedAt),
    preferences: toPreferencesDto(p.preferences),
    marketingConsent: p.marketingConsent,
    status: profile.status,
    registeredAt: iso(p.registeredAt),
    deletionRequestedAt: iso(p.deletionRequestedAt),
    deletionScheduledFor: iso(profile.deletionScheduledFor),
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toSessionDto(
  session: UserSession,
  currentSupabaseSessionId: string | null = null,
): SessionDto {
  const s = session.props;
  return {
    id: s.id,
    deviceLabel: s.deviceLabel,
    platform: s.platform,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    status: session.status,
    isCurrent:
      currentSupabaseSessionId !== null && s.supabaseSessionId === currentSupabaseSessionId,
    lastSeenAt: s.lastSeenAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
    revokedAt: iso(s.revokedAt),
  };
}

export function toDataExportJobDto(job: DataExportJob): DataExportJobDto {
  const j = job.props;
  return {
    id: j.id,
    status: j.status,
    fileId: j.fileId,
    requestedAt: j.requestedAt.toISOString(),
    startedAt: iso(j.startedAt),
    completedAt: iso(j.completedAt),
    error: j.error,
  };
}

export function toAuthUserDto(user: AuthUser): AuthUserDto {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    emailVerifiedAt: iso(user.emailVerifiedAt),
    phoneVerifiedAt: iso(user.phoneVerifiedAt),
    mfaEnrolled: user.mfaEnrolled,
  };
}

export function toAuthSessionDto(session: AuthSession): AuthSessionDto {
  return {
    sessionId: session.sessionId,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: iso(session.expiresAt),
    user: toAuthUserDto(session.user),
  };
}

export function toMfaFactorDto(factor: MfaFactor): MfaFactorDto {
  return { ...factor, createdAt: iso(factor.createdAt) };
}

export function toTotpEnrollmentDto(enrollment: TotpEnrollment): TotpEnrollmentDto {
  return { ...enrollment };
}
