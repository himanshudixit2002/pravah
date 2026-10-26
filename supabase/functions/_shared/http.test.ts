import { CommonErrors, SequentialIdGenerator } from '@pravah/kernel';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  authenticateUser,
  correlationIdFor,
  errorResponse,
  json,
  requireJobSecret,
  secretsMatch,
  statusFor,
  type AccessTokenVerifier,
} from './http';

const SECRET = 'a-job-secret-of-some-length';

function post(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/functions/v1/x', { method: 'POST', headers });
}

describe('statusFor', () => {
  it('maps the shared codes', () => {
    expect(statusFor('VALIDATION_FAILED')).toBe(400);
    expect(statusFor('UNAUTHENTICATED')).toBe(401);
    expect(statusFor('FORBIDDEN')).toBe(403);
    expect(statusFor('JOB_NOT_FOUND')).toBe(404);
    expect(statusFor('METHOD_NOT_ALLOWED')).toBe(405);
    expect(statusFor('CONFLICT')).toBe(409);
    expect(statusFor('UNEXPECTED')).toBe(500);
  });

  it('treats unknown module codes as rule refusals and *_NOT_FOUND as missing', () => {
    expect(statusFor('BILLING_SAME_PLAN')).toBe(422);
    expect(statusFor('ORG_NOT_FOUND')).toBe(404);
  });
});

describe('responses', () => {
  it('serialises JSON with the right content type', async () => {
    const response = json({ ok: true }, 201);
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({ ok: true });
  });

  it('shows details of client errors only', async () => {
    const client = errorResponse(CommonErrors.Forbidden({ permission: 'x' }), 'corr-1');
    expect(client.status).toBe(403);
    expect(await client.json()).toEqual({
      ok: false,
      correlationId: 'corr-1',
      error: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to do this',
        details: { permission: 'x' },
      },
    });
    const server = errorResponse(CommonErrors.Unexpected({ sql: 'secret detail' }), 'corr-2');
    expect(server.status).toBe(500);
    expect(await server.json()).toEqual({
      ok: false,
      correlationId: 'corr-2',
      error: { code: 'UNEXPECTED', message: 'Something went wrong; please try again' },
    });
  });
});

describe('job secret', () => {
  it('compares secrets without short-circuiting on length or content', () => {
    expect(secretsMatch(SECRET, SECRET)).toBe(true);
    expect(secretsMatch(`${SECRET}x`, SECRET)).toBe(false);
    expect(secretsMatch(SECRET.slice(0, -1), SECRET)).toBe(false);
    expect(secretsMatch('', SECRET)).toBe(false);
    expect(secretsMatch(SECRET.replace('a', 'b'), SECRET)).toBe(false);
  });

  it('refuses a request without the header or with a wrong one', () => {
    expect(requireJobSecret(post(), SECRET).ok).toBe(false);
    const wrong = requireJobSecret(post({ 'X-Job-Secret': 'nope' }), SECRET);
    expect(!wrong.ok && wrong.error.code).toBe('UNAUTHENTICATED');
    expect(requireJobSecret(post({ 'X-Job-Secret': SECRET }), SECRET).ok).toBe(true);
  });
});

describe('correlationIdFor', () => {
  it('keeps a well-formed caller id and mints one otherwise', () => {
    const ids = new SequentialIdGenerator();
    expect(
      correlationIdFor(post({ 'X-Correlation-Id': 'pravah-job-x:20261026T000000' }), ids),
    ).toBe('pravah-job-x:20261026T000000');
    expect(correlationIdFor(post({ 'X-Correlation-Id': 'has spaces in it' }), ids)).toBe(
      '00000000-0000-4000-8000-000000000001',
    );
    expect(correlationIdFor(post({ 'X-Correlation-Id': 'short' }), ids)).toBe(
      '00000000-0000-4000-8000-000000000002',
    );
    expect(correlationIdFor(post(), ids)).toBe('00000000-0000-4000-8000-000000000003');
  });
});

describe('authenticateUser', () => {
  const user = { id: '55555555-5555-4555-8555-555555555555', email: 'a@example.com' };
  const verifier = (answer: Awaited<ReturnType<AccessTokenVerifier['getUser']>>) => {
    const tokens: string[] = [];
    const fake: AccessTokenVerifier = {
      getUser: (jwt) => {
        tokens.push(jwt);
        return Promise.resolve(answer);
      },
    };
    return { fake, tokens };
  };

  it('verifies the bearer token with the auth server and returns the caller', async () => {
    const { fake, tokens } = verifier({ data: { user }, error: null });
    const result = await authenticateUser(post({ Authorization: 'Bearer token-1' }), fake);
    expect(tokens).toEqual(['token-1']);
    expect(result).toEqual({
      ok: true,
      value: { userId: user.id, email: 'a@example.com', phone: null, accessToken: 'token-1' },
    });
  });

  it('refuses a missing or malformed header without asking the auth server', async () => {
    const { fake, tokens } = verifier({ data: { user }, error: null });
    expect((await authenticateUser(post(), fake)).ok).toBe(false);
    expect((await authenticateUser(post({ Authorization: 'Basic abc' }), fake)).ok).toBe(false);
    expect(tokens).toEqual([]);
  });

  it('refuses a token the auth server rejects', async () => {
    const { fake } = verifier({ data: { user: null }, error: { message: 'invalid JWT' } });
    const result = await authenticateUser(post({ Authorization: 'Bearer expired' }), fake);
    expect(!result.ok && result.error.code).toBe('UNAUTHENTICATED');
  });

  it('accepts a real supabase-js auth client as the verifier', () => {
    const client = createClient('http://127.0.0.1:54321', 'anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const real: AccessTokenVerifier = client.auth;
    expect(typeof real.getUser).toBe('function');
  });
});
