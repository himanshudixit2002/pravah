import { defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config';

/**
 * Shared Vitest base. Packages call `libraryConfig()` or `reactConfig()` and may merge overrides.
 * Coverage thresholds are strict for the critical packages (money, tax, ledger, rules, codes).
 */
export function libraryConfig(overrides: ViteUserConfig = {}): ViteUserConfig {
  return mergeConfig(
    defineConfig({
      test: {
        environment: 'node',
        include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
        passWithNoTests: false,
        coverage: {
          provider: 'v8',
          reporter: ['text-summary', 'lcov'],
          include: ['src/**/*.ts'],
          exclude: ['src/**/*.test.ts', 'src/**/index.ts', 'src/**/*.d.ts'],
        },
      },
    }),
    overrides,
  );
}

export function reactConfig(overrides: ViteUserConfig = {}): ViteUserConfig {
  return mergeConfig(
    defineConfig({
      test: {
        environment: 'jsdom',
        include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
        passWithNoTests: false,
        setupFiles: [],
      },
    }),
    overrides,
  );
}
