import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as testingEntry from './infrastructure/__contracts__';
import * as runtimeEntry from './index';

// The contract suites import Vitest. Re-exporting them from the runtime entry would pull Vitest
// into the Next.js, Deno and Metro bundles of everything that imports this module.
describe('@pravah/reporting entry points', () => {
  it('keeps the Vitest contract suites out of the runtime entry and publishes them as /testing', () => {
    expect(Object.keys(runtimeEntry).filter((name) => name.endsWith('Contract'))).toEqual([]);
    const manifest: unknown = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    );
    expect(manifest).toMatchObject({
      exports: {
        './testing': {
          types: './src/infrastructure/__contracts__/index.ts',
          default: './src/infrastructure/__contracts__/index.ts',
        },
      },
    });
    expect(
      Object.keys(testingEntry)
        .filter((name) => name.endsWith('Contract'))
        .sort(),
    ).toEqual([
      'cashPositionSourceContract',
      'reportDeliveryContract',
      'reportExportRepositoryContract',
      'reportFileStoreContract',
      'reportRendererContract',
      'reportScheduleRepositoryContract',
      'savedFilterRepositoryContract',
      'widgetLayoutRepositoryContract',
    ]);
  });
});
