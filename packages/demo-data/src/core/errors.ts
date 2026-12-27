import { defineError } from '@pravah/kernel';

/** Failures of the seed itself (as opposed to a module refusing an input, which keeps its own code). */
export const DemoDataErrors = {
  /** A step needs a record an earlier step should have created (a plan or ordering bug). */
  MissingReference: defineError('SEED_MISSING_REFERENCE', 'A record the seed depends on is missing'),
  /** A step ran into a module error; details carry the step, the operation and the module error. */
  StepFailed: defineError('SEED_STEP_FAILED', 'A seed step failed'),
  /** Handlers failed while the outbox was drained; details list the failures. */
  DrainFailed: defineError('SEED_DRAIN_FAILED', 'Event handlers failed while the outbox drained'),
  /** The environment cannot provide something a step needs (an account, an upload target...). */
  EnvironmentFailed: defineError('SEED_ENVIRONMENT_FAILED', 'The seed environment failed'),
} as const;
