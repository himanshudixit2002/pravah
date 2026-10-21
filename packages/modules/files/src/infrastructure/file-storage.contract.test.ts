import { FixedClock } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  fileStorageContract,
  type FileStorageFixture,
} from './__contracts__/file-storage.contract';
import { InMemoryFileStorage } from './in-memory-file-storage';
import { SupabaseFileStorage } from './supabase-file-storage';
import { createFakeSupabase } from './testing/fake-supabase-client';

describeContract(
  'FileStorage',
  (): FileStorageFixture => {
    const storage = new InMemoryFileStorage(new FixedClock());
    return {
      storage,
      completeUpload: (ref, body) => storage.putObject(ref, body),
    };
  },
  fileStorageContract,
  'InMemoryFileStorage',
);

describeContract(
  'FileStorage',
  (): FileStorageFixture => {
    const fake = createFakeSupabase({});
    return {
      storage: new SupabaseFileStorage(fake.client, new FixedClock()),
      completeUpload: (ref, body) =>
        fake.storage.put(ref.bucket, ref.path, {
          size: body.sizeBytes,
          contentType: body.contentType,
        }),
    };
  },
  fileStorageContract,
  'SupabaseFileStorage (fake client)',
);
