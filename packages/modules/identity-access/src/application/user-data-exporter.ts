import { err, ok, type AsyncResult, type Clock, type UserId } from '@pravah/kernel';
import { toDataExportJobDto, toProfileDto, toSessionDto } from '../contracts/mappers';
import { IdentityErrors } from '../domain/errors';
import {
  type DataExportJobRepository,
  type SessionRegistry,
  type UserDataContributor,
  type UserDataExport,
  type UserDataExporter,
  type UserProfileRepository,
} from '../domain/ports';

export const IDENTITY_EXPORT_SECTION = 'identity-access';
const EXPORT_JOB_HISTORY_LIMIT = 50;

/**
 * Gathers every registered module's rows for one user. A failing contributor fails the whole
 * export: a partial archive would silently misrepresent what the platform holds.
 */
export class CompositeUserDataExporter implements UserDataExporter {
  private readonly contributors = new Map<string, UserDataContributor>();

  constructor(
    private readonly clock: Clock,
    initial: readonly UserDataContributor[] = [],
  ) {
    for (const contributor of initial) this.register(contributor);
  }

  register(contributor: UserDataContributor): void {
    if (this.contributors.has(contributor.key)) {
      throw new Error(`Duplicate user data contributor: ${contributor.key}`);
    }
    this.contributors.set(contributor.key, contributor);
  }

  contributorKeys(): readonly string[] {
    return [...this.contributors.keys()];
  }

  async build(userId: UserId): AsyncResult<UserDataExport> {
    const sections: Record<string, unknown> = {};
    for (const [key, contributor] of this.contributors) {
      const collected = await contributor.collect(userId);
      if (!collected.ok) {
        return err(
          IdentityErrors.ExportContributorFailed({
            contributor: key,
            code: collected.error.code,
            message: collected.error.message,
          }),
        );
      }
      sections[key] = collected.value;
    }
    return ok({ userId, generatedAt: this.clock.now().toISOString(), sections });
  }
}

/** This module's own contribution: profile, consent log, devices and export history. */
export function createIdentityAccessContributor(deps: {
  readonly profiles: UserProfileRepository;
  readonly sessions: SessionRegistry;
  readonly exportJobs: DataExportJobRepository;
}): UserDataContributor {
  return {
    key: IDENTITY_EXPORT_SECTION,
    async collect(userId) {
      const profile = await deps.profiles.findById(userId);
      if (!profile.ok) return profile;
      const sessions = await deps.sessions.listForUser(userId, { includeRevoked: true });
      if (!sessions.ok) return sessions;
      const jobs = await deps.exportJobs.listForUser(userId, EXPORT_JOB_HISTORY_LIMIT);
      if (!jobs.ok) return jobs;
      return ok({
        profile: profile.value === null ? null : toProfileDto(profile.value),
        consentLog: profile.value === null ? [] : [...profile.value.props.consentLog],
        sessions: sessions.value.map((s) => toSessionDto(s)),
        dataExportJobs: jobs.value.map(toDataExportJobDto),
      });
    },
  };
}
