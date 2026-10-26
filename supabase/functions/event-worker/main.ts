import {
  createWorkerServices,
  openWorkerSession,
  policyFromEnv,
  queueDatabaseUrl,
} from '../_shared/container';
import { WorkerEnvSchema } from '../_shared/env';
import { createEventWorkerHandler } from '../_shared/event-worker';
import { createPlatform } from '../_shared/platform';
import { connectPostgres } from '../_shared/postgres';
import { serveFunction } from '../_shared/runtime';

// Composition root of the event worker (bundled into ../_dist/event-worker.js; see ../README.md).
serveFunction('event-worker', WorkerEnvSchema, (env) => {
  const platform = createPlatform('event-worker', env);
  return createEventWorkerHandler({
    jobSecret: env.JOB_SECRET,
    policy: policyFromEnv(env),
    platform,
    openSession: (correlationId) =>
      openWorkerSession(
        createWorkerServices(env, platform, correlationId),
        connectPostgres(queueDatabaseUrl(env)),
      ),
  });
});
