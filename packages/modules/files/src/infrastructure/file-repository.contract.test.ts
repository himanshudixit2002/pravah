import { InMemoryEventBus } from '@pravah/events';
import { FixedClock } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  fileRepositoryContract,
  type FileRepositoryFixture,
} from './__contracts__/file-repository.contract';
import { InMemoryFileRepository } from './in-memory-file-repository';
import { SupabaseFileRepository } from './supabase-file-repository';
import { registerFilesRpcs } from './testing/fake-files-rpcs';
import { createFakeFilesTable, createFakeSupabase } from './testing/fake-supabase-client';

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

describeContract(
  'FileRepository',
  (): FileRepositoryFixture => {
    const clock = new FixedClock();
    const files = createFakeFilesTable(clock);
    const fake = createFakeSupabase({ files });
    const outbox: string[] = [];
    registerFilesRpcs(fake, files, outbox);
    return {
      repository: new SupabaseFileRepository(fake.client),
      publishedEventNames: () => outbox,
      storeClock: clock,
    };
  },
  fileRepositoryContract,
  'SupabaseFileRepository (fake client)',
);
