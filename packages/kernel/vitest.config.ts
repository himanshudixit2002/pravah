import { libraryConfig } from '@pravah/config/vitest';

export default libraryConfig({
  test: {
    coverage: {
      thresholds: { lines: 95, functions: 95, branches: 90, statements: 95 },
    },
  },
});
