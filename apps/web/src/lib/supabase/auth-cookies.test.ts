import { describe, expect, it } from 'vitest';
import { authCookieOptions, isSupabaseAuthCookie, remembersDevice } from './auth-cookies';

const LONG = { path: '/', sameSite: 'lax', maxAge: 34_560_000 } as const;

describe('auth cookies', () => {
  it('recognises the Supabase auth cookie and its chunks only', () => {
    expect(isSupabaseAuthCookie('sb-127-auth-token')).toBe(true);
    expect(isSupabaseAuthCookie('sb-127-auth-token.1')).toBe(true);
    expect(isSupabaseAuthCookie('sb-127-auth-token-code-verifier')).toBe(false);
    expect(isSupabaseAuthCookie('NEXT_LOCALE')).toBe(false);
  });

  it('remembers the device unless the marker says 0', () => {
    expect(remembersDevice(undefined)).toBe(true);
    expect(remembersDevice('1')).toBe(true);
    expect(remembersDevice('0')).toBe(false);
  });

  it('turns auth cookies into browser-session cookies when the device is not remembered', () => {
    const cookie = { name: 'sb-127-auth-token.0', value: 'base64-abc', options: LONG };
    expect(authCookieOptions(cookie, true)).toBe(LONG);
    expect(authCookieOptions(cookie, false)).toEqual({ path: '/', sameSite: 'lax' });
  });

  it('keeps deletions and unrelated cookies as they are', () => {
    const deletion = { name: 'sb-127-auth-token.1', value: '', options: { path: '/', maxAge: 0 } };
    expect(authCookieOptions(deletion, false)).toEqual({ path: '/', maxAge: 0 });
    const verifier = { name: 'sb-127-auth-token-code-verifier', value: 'x', options: LONG };
    expect(authCookieOptions(verifier, false)).toBe(LONG);
  });
});
