import { InMemoryEventBus } from '@pravah/events';
import { FixedClock } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  fileRepositoryContract,
  type FileRepositoryFixture,
} from './__contracts__/file-repository.contract';
import { InMemoryFileRepository } from './in-memory-file-repository';
import { SupabaseFileRepository } from './supabase-file-repository';
import {
  createFakeFilesTable,
  createFakeSupabase,
  type FakeTable,
  type Row,
} from './testing/fake-supabase-client';

describeContract(
  'FileRepository',
  (): FileRepositoryFixture => {
    const bus = new InMemoryEventBus();
    return {
      repository: new InMemoryFileRepository(bus),
      publishedEventNames: () => bus.published.map((e) => e.name),
    };
  },
  fileRepositoryContract,
  'InMemoryFileRepository',
);

/** Emulates `files_finalize` and `files_quota_used` over the fake table, mirroring the SQL functions. */
function registerFilesRpcs(
  table: FakeTable,
  outbox: string[],
): Record<
  string,
  (args: Record<string, unknown>) => { data: unknown; error: { message: string } | null }
> {
  return {
    files_finalize: (args) => {
      const row = table.rows.find((r) => r.id === args.p_file_id);
      if (row === undefined)
        return {
          data: null,
          error: { message: `NOT_FOUND: file ${String(args.p_file_id)} not found` },
        };
      if (row.status !== 'pending')
        return {
          data: null,
          error: { message: `INVALID_STATE_TRANSITION: ${String(row.status)} -> ready` },
        };
      const updated = table.update(row, {
        status: 'ready',
        size_bytes: args.p_size,
        width: args.p_width ?? null,
        height: args.p_height ?? null,
        checksum: args.p_checksum ?? null,
      });
      outbox.push('FileUploaded');
      return { data: updated, error: null };
    },
    files_quota_used: (args) => ({
      data: table.rows
        .filter(
          (r: Row) =>
            r.organization_id === args.p_org &&
            r.owner_user_id === null &&
            r.deleted_at === null &&
            (r.status === 'pending' || r.status === 'ready'),
        )
        .reduce((sum, r) => sum + Number(r.size_bytes), 0),
      error: null,
    }),
  };
}

describeContract(
  'FileRepository',
  (): FileRepositoryFixture => {
    const clock = new FixedClock();
    const files = createFakeFilesTable(clock);
    const fake = createFakeSupabase({ files });
    const outbox: string[] = [];
    for (const [name, handler] of Object.entries(registerFilesRpcs(files, outbox)))
      fake.rpcs.set(name, handler);
    return {
      repository: new SupabaseFileRepository(fake.client),
      publishedEventNames: () => outbox,
    };
  },
  fileRepositoryContract,
  'SupabaseFileRepository (fake client)',
);
