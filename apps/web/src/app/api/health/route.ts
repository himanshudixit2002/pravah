import { createActorContext } from '@pravah/kernel';
import { connection } from 'next/server';
import { getPublicContainer } from '@/server/container';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * Liveness and readiness for load balancers and uptime checks. The database probe goes through a
 * real use case (the public plan list), so it also proves the anon role, RLS and the module wiring.
 * 200 when healthy, 503 when the database cannot be reached.
 */
export async function GET(): Promise<Response> {
  await connection();
  const { billing, platform } = getPublicContainer();
  const probeStart = performance.now();
  const plans = await billing.listPlans.execute(
    {},
    createActorContext({ clock: platform.clock, logger: platform.logger }),
  );
  const latencyMs = Math.round(performance.now() - probeStart);
  const healthy = plans.ok;
  if (!plans.ok)
    platform.logger.warn('health check: database probe failed', { code: plans.error.code });
  return Response.json(
    {
      status: healthy ? 'ok' : 'degraded',
      service: 'web',
      time: platform.clock.now().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      checks: { database: { status: healthy ? 'ok' : 'error', latencyMs } },
    },
    { status: healthy ? 200 : 503, headers: NO_STORE },
  );
}
