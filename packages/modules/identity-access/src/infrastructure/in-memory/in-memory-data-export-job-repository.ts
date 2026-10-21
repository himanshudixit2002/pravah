import { err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type DataExportJob } from '../../domain/data-export-job';
import { IdentityErrors } from '../../domain/errors';
import { type DataExportJobRepository } from '../../domain/ports';
import { type DataExportJobId } from '../../domain/types';

export class InMemoryDataExportJobRepository implements DataExportJobRepository {
  private readonly rows = new Map<DataExportJobId, DataExportJob>();

  seed(job: DataExportJob): void {
    this.rows.set(job.id, job);
  }

  all(): readonly DataExportJob[] {
    return [...this.rows.values()];
  }

  findById(jobId: DataExportJobId): AsyncResult<DataExportJob | null> {
    return Promise.resolve(ok(this.rows.get(jobId) ?? null));
  }

  findPendingForUser(userId: UserId): AsyncResult<DataExportJob | null> {
    const pending = this.forUser(userId).find((j) => j.isPending);
    return Promise.resolve(ok(pending ?? null));
  }

  listForUser(userId: UserId, limit: number): AsyncResult<readonly DataExportJob[]> {
    const jobs = this.forUser(userId)
      .sort((a, b) => b.props.requestedAt.getTime() - a.props.requestedAt.getTime())
      .slice(0, limit);
    return Promise.resolve(ok(jobs));
  }

  request(job: DataExportJob): AsyncResult<DataExportJob> {
    const pending = this.forUser(job.props.userId).find((j) => j.isPending);
    if (pending !== undefined) return Promise.resolve(ok(pending));
    this.rows.set(job.id, job);
    return Promise.resolve(ok(job));
  }

  update(job: DataExportJob): AsyncResult<DataExportJob> {
    if (!this.rows.has(job.id)) {
      return Promise.resolve(err(IdentityErrors.DataExportJobNotFound({ jobId: job.id })));
    }
    this.rows.set(job.id, job);
    return Promise.resolve(ok(job));
  }

  listQueued(limit: number): AsyncResult<readonly DataExportJob[]> {
    const queued = [...this.rows.values()]
      .filter((j) => j.props.status === 'queued')
      .sort((a, b) => a.props.requestedAt.getTime() - b.props.requestedAt.getTime())
      .slice(0, limit);
    return Promise.resolve(ok(queued));
  }

  private forUser(userId: UserId): DataExportJob[] {
    return [...this.rows.values()].filter((j) => j.props.userId === userId);
  }
}
