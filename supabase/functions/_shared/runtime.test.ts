import { type LogLevel } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { JobEnvSchema } from './env';
import { json } from './http';
import { type LogSink } from './logger';
import { denoRuntime, serveFunction, type DenoRuntime, type RequestHandler } from './runtime';

function fakeDeno(env: Record<string, string>): DenoRuntime & { served: RequestHandler[] } {
  const served: RequestHandler[] = [];
  return {
    served,
    env: { toObject: () => env },
    serve: (handler) => {
      served.push(handler);
      return undefined;
    },
  };
}

const valid = {
  SUPABASE_URL: 'http://kong:8000',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  JOB_SECRET: 'a-sufficiently-long-secret',
};

describe('serveFunction', () => {
  it('serves the handler built from the validated environment', async () => {
    const deno = fakeDeno(valid);
    const seen: string[] = [];
    serveFunction(
      'scheduled',
      JobEnvSchema,
      (env) => {
        seen.push(env.JOB_SECRET, env.APP_ENV);
        return () => json({ built: true });
      },
      { deno },
    );
    expect(seen).toEqual(['a-sufficiently-long-secret', 'local']);
    const response = await deno.served[0]?.(new Request('http://localhost/'));
    expect(await response?.json()).toEqual({ built: true });
  });

  it('serves a 500 handler and logs the bad variable names when the environment is invalid', async () => {
    const deno = fakeDeno({ ...valid, JOB_SECRET: 'short' });
    const lines: { level: LogLevel; line: string }[] = [];
    const sink: LogSink = { write: (level, line) => lines.push({ level, line }) };
    let built = false;
    serveFunction(
      'scheduled',
      JobEnvSchema,
      () => {
        built = true;
        return () => json({});
      },
      { deno, sink },
    );
    expect(built).toBe(false);
    const response = await deno.served[0]?.(new Request('http://localhost/'));
    expect(response?.status).toBe(500);
    expect(await response?.json()).toMatchObject({ error: { code: 'FUNCTION_MISCONFIGURED' } });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('error');
    expect(lines[0]?.line).toContain('JOB_SECRET');
    expect(lines[0]?.line).not.toContain('short"');
  });
});

describe('denoRuntime', () => {
  it('refuses to run outside the edge runtime', () => {
    expect(() => denoRuntime()).toThrow('Supabase edge runtime');
  });
});
