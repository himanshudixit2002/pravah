import { defineError } from '@pravah/kernel';

/** Failures that belong to the function layer itself rather than to a module. */
export const FunctionErrors = {
  Misconfigured: defineError(
    'FUNCTION_MISCONFIGURED',
    'The function is missing required configuration',
  ),
  MethodNotAllowed: defineError('METHOD_NOT_ALLOWED', 'This method is not allowed here'),
  JobNotFound: defineError('JOB_NOT_FOUND', 'No scheduled job has this name'),
  JobRequired: defineError('JOB_REQUIRED', 'Name the job to run with ?job=<name>'),
  CapabilityUnavailable: defineError(
    'WORKER_CAPABILITY_UNAVAILABLE',
    'This step is not available in the worker yet',
  ),
} as const;
