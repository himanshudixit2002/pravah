import { IdentityErrors } from '@pravah/identity-access';
import { CommonErrors, err, ok } from '@pravah/kernel';
import { OrganizationErrors } from '@pravah/organizations';
import enIN from '../locales/en-IN.json';
import {
  DomainFailure,
  ERROR_MESSAGE_KEYS,
  errorCodeOf,
  errorMessageKey,
  unwrap,
  unwrapAsync,
} from './errors';

describe('error messages', () => {
  it('maps known codes to catalog keys and keeps the code for support', () => {
    expect(errorMessageKey(IdentityErrors.OtpExpired())).toBe('OTP_EXPIRED');
    expect(errorMessageKey(OrganizationErrors.InviteNotForUser())).toBe('INVITE_INVALID');
    expect(errorCodeOf(IdentityErrors.OtpExpired())).toBe('IDENTITY_OTP_EXPIRED');
  });

  it('unwraps DomainFailure, recognises network failures and falls back to UNEXPECTED', () => {
    expect(errorMessageKey(new DomainFailure(CommonErrors.Forbidden()))).toBe('FORBIDDEN');
    expect(errorCodeOf(new TypeError('Network request failed'))).toBe('NETWORK');
    expect(errorMessageKey(new TypeError('Network request failed'))).toBe('NETWORK');
    expect(errorMessageKey(new Error('boom'))).toBe('UNEXPECTED');
    expect(errorCodeOf('weird')).toBe('UNEXPECTED');
    expect(errorMessageKey(CommonErrors.Conflict().withDetails({ x: 1 }))).toBe('CONFLICT');
  });

  it('has a message in the catalog for every mapped key', () => {
    for (const key of Object.values(ERROR_MESSAGE_KEYS)) {
      expect(enIN.errors[key]).toEqual(expect.any(String));
    }
  });
});

describe('unwrap', () => {
  it('returns values and throws domain failures as Error instances', async () => {
    expect(unwrap(ok(3))).toBe(3);
    expect(() => unwrap(err(CommonErrors.NotFound()))).toThrow(DomainFailure);
    await expect(unwrapAsync(Promise.resolve(err(CommonErrors.NotFound())))).rejects.toMatchObject({
      domainError: { code: 'NOT_FOUND' },
    });
  });
});
