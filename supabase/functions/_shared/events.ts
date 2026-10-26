import { type AnyEventHandler } from '@pravah/events';
import { JobRegistry, type JobDefinition } from './jobs';
import { MODULE_REGISTRATIONS } from './modules/registrations';
import { type ModuleRegistration, type WorkerServices } from './modules/types';

/** Every registered module's event handlers, in registration order. */
export function allHandlers(
  services: WorkerServices,
  registrations: readonly ModuleRegistration[] = MODULE_REGISTRATIONS,
): readonly AnyEventHandler[] {
  return registrations.flatMap((registration) => registration.handlers?.(services) ?? []);
}

/** Every registered module's scheduled jobs. */
export function allJobs(
  services: WorkerServices,
  registrations: readonly ModuleRegistration[] = MODULE_REGISTRATIONS,
): readonly JobDefinition[] {
  return registrations.flatMap((registration) => registration.jobs?.(services) ?? []);
}

export function createJobRegistry(
  services: WorkerServices,
  registrations: readonly ModuleRegistration[] = MODULE_REGISTRATIONS,
): JobRegistry {
  return new JobRegistry(allJobs(services, registrations));
}
