import { CommonErrors, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { DataExportJob } from '../domain/data-export-job';
import { type DataExportJobId, type SessionId } from '../domain/types';
import { UserProfile } from '../domain/user-profile';
import { UserSession } from '../domain/user-session';
import {
  PhoneOtpInputSchema,
  SignInWithPasswordInputSchema,
  SignOutInputSchema,
  VerifyOtpInputSchema,
  VerifyTotpInputSchema,
} from './auth';
import { EmailSchema, PhoneSchema } from './common';
import {
  toAuthSessionDto,
  toDataExportJobDto,
  toMfaFactorDto,
  toProfileDto,
  toSessionDto,
  toTotpEnrollmentDto,
} from './mappers';
import { ProfileDtoSchema, RegisterUserInputSchema, UpdateProfileInputSchema } from './profile';
import { ListSessionsInputSchema, RecordLoginInputSchema, SessionDtoSchema } from './sessions';
import { validateInput } from './validate';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

describe('input contracts', () => {
  it('accept normalised contacts only', () => {
    expect(EmailSchema.safeParse('ravi@example.com').success).toBe(true);
    expect(EmailSchema.safeParse('ravi at example').success).toBe(false);
    expect(PhoneSchema.safeParse('+919876543210').success).toBe(true);
    expect(PhoneSchema.safeParse('98765 43210').success).toBe(false);
  });

  it('validate sign-in and OTP inputs', () => {
    expect(
      SignInWithPasswordInputSchema.safeParse({
        credentials: { email: 'a@b.co', password: 'longenough' },
      }).success,
    ).toBe(true);
    expect(
      SignInWithPasswordInputSchema.safeParse({
        credentials: { email: 'a@b.co', password: 'short' },
      }).success,
    ).toBe(false);
    expect(
      PhoneOtpInputSchema.safeParse({ phone: '+919876543210', channel: 'whatsapp' }).success,
    ).toBe(true);
    expect(
      VerifyOtpInputSchema.safeParse({ type: 'sms', phone: '+919876543210', token: '123456' })
        .success,
    ).toBe(true);
    expect(
      VerifyOtpInputSchema.safeParse({ type: 'sms', email: 'a@b.co', token: '123456' }).success,
    ).toBe(false);
    expect(VerifyTotpInputSchema.safeParse({ factorId: 'f', code: '12345' }).success).toBe(false);
    expect(SignOutInputSchema.parse({})).toEqual({ scope: 'local', supabaseSessionId: null });
  });

  it('apply defaults and bounds on session and profile inputs', () => {
    expect(RecordLoginInputSchema.parse({ supabaseSessionId: 's', platform: 'ios' })).toEqual({
      supabaseSessionId: 's',
      platform: 'ios',
      deviceLabel: null,
      userAgent: null,
      ipAddress: null,
    });
    expect(ListSessionsInputSchema.parse({})).toEqual({
      includeRevoked: false,
      currentSupabaseSessionId: null,
    });
    expect(UpdateProfileInputSchema.safeParse({ expectedVersion: 0 }).success).toBe(false);
    expect(
      UpdateProfileInputSchema.safeParse({ expectedVersion: 1, avatarFileId: null }).success,
    ).toBe(true);
    expect(RegisterUserInputSchema.safeParse({ method: 'google', email: null }).success).toBe(true);
  });

  it('validateInput turns issues into a ValidationFailed result', () => {
    const result = validateInput(RecordLoginInputSchema, { platform: 'web' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(CommonErrors.ValidationFailed.code);
      expect(result.error.details.issues).toEqual([expect.stringContaining('supabaseSessionId')]);
    }
  });
});

describe('mappers', () => {
  it('produce DTOs that satisfy their schemas', () => {
    const created = UserProfile.create({
      id: USER,
      displayName: 'Ravi',
      email: 'ravi@example.com',
      emailVerifiedAt: NOW,
      now: NOW,
    });
    if (!created.ok) throw new Error('setup');
    const scheduled = created.value.requestDeletion(NOW);
    if (!scheduled.ok) throw new Error('setup');
    const profileDto = toProfileDto(scheduled.value);
    expect(ProfileDtoSchema.safeParse(profileDto).success).toBe(true);
    expect(profileDto).toMatchObject({
      status: 'deletion_scheduled',
      deletionScheduledFor: '2026-05-01T09:00:00.000Z',
      emailVerifiedAt: NOW.toISOString(),
      registeredAt: null,
    });

    const session = UserSession.create({
      id: '00000000-0000-4000-8000-0000000000a1' as SessionId,
      userId: USER,
      supabaseSessionId: 'sess-1',
      deviceLabel: 'Laptop',
      platform: 'web',
      userAgent: null,
      ipAddress: null,
      now: NOW,
    });
    const sessionDto = toSessionDto(session, 'sess-1');
    expect(SessionDtoSchema.safeParse(sessionDto).success).toBe(true);
    expect(sessionDto.isCurrent).toBe(true);
    expect(toSessionDto(session).isCurrent).toBe(false);

    const job = DataExportJob.request({
      id: '00000000-0000-4000-8000-0000000000e1' as DataExportJobId,
      userId: USER,
      now: NOW,
    });
    expect(toDataExportJobDto(job)).toEqual({
      id: job.id,
      status: 'queued',
      fileId: null,
      requestedAt: NOW.toISOString(),
      startedAt: null,
      completedAt: null,
      error: null,
    });

    expect(
      toAuthSessionDto({
        sessionId: 's',
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: NOW,
        user: {
          id: USER,
          email: null,
          phone: '+919876543210',
          emailVerifiedAt: null,
          phoneVerifiedAt: NOW,
          createdAt: NOW,
          mfaEnrolled: false,
        },
      }),
    ).toEqual({
      sessionId: 's',
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: NOW.toISOString(),
      user: {
        id: USER,
        email: null,
        phone: '+919876543210',
        emailVerifiedAt: null,
        phoneVerifiedAt: NOW.toISOString(),
        mfaEnrolled: false,
      },
    });
    expect(
      toMfaFactorDto({
        id: 'f',
        type: 'totp',
        friendlyName: null,
        status: 'unverified',
        createdAt: null,
      }),
    ).toEqual({
      id: 'f',
      type: 'totp',
      friendlyName: null,
      status: 'unverified',
      createdAt: null,
    });
    expect(
      toTotpEnrollmentDto({ factorId: 'f', qrCodeSvg: '<svg/>', secret: 's', uri: 'u' }),
    ).toEqual({
      factorId: 'f',
      qrCodeSvg: '<svg/>',
      secret: 's',
      uri: 'u',
    });
  });
});
