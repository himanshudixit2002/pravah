import { createWorkerServices } from '../_shared/container';
import { JobEnvSchema } from '../_shared/env';
import { createJobRegistry } from '../_shared/events';
import { LogJobRunRecorder } from '../_shared/jobs';
import { createPlatform } from '../_shared/platform';
import { serveFunction } from '../_shared/runtime';
import { createScheduledHandler } from '../_shared/scheduled';

// Composition root of the scheduled jobs (bundled into ../_dist/scheduled.js; see ../README.md).
serveFunction('scheduled', JobEnvSchema, (env) => {
  const platform = createPlatform('scheduled', env);
  return createScheduledHandler({
    jobSecret: env.JOB_SECRET,
    platform,
    jobsFor: (correlationId) =>
      createJobRegistry(createWorkerServices(env, platform, correlationId)),
    recorder: new LogJobRunRecorder(platform.logger),
  });
});
