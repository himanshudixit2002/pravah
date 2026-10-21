import { z } from 'zod';
import { LOCALES, PLATFORMS, SIGN_IN_METHODS, THEMES } from '../domain/types';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

export const LocaleSchema = z.enum(LOCALES);
export const ThemeSchema = z.enum(THEMES);
export const PlatformSchema = z.enum(PLATFORMS);
export const SignInMethodSchema = z.enum(SIGN_IN_METHODS);

/** Contracts accept normalised values only; the UI runs raw input through the kernel `Email`/`Phone` first. */
export const EmailSchema = z.email().max(254);
export const PhoneSchema = z.string().regex(/^\+[1-9]\d{6,14}$/, 'E.164 phone number');

/** Supabase OTPs are 6 digits; email OTPs and token hashes can be longer. */
export const OtpTokenSchema = z.string().trim().min(6).max(128);
export const TotpCodeSchema = z.string().regex(/^\d{6}$/, '6-digit code');

/** Supabase passwords default to a 6-character minimum; we ask for 8 and cap at 72 (bcrypt). */
export const PasswordSchema = z.string().min(8).max(72);

export const CaptchaTokenSchema = z.string().min(1).max(4096);
