const expoPreset = require('jest-expo/jest-preset');
const hiddenDependencies = require('./config/hidden-dependencies');

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** Same resolution as metro.config.js `extraNodeModules` (see config/hidden-dependencies.js). */
const hiddenDependencyMappings = Object.fromEntries(
  Object.entries(hiddenDependencies).flatMap(([name, directory]) => [
    [`^${escapeRegExp(name)}$`, directory],
    [`^${escapeRegExp(name)}/(.*)$`, `${directory}/$1`],
  ]),
);

/**
 * Packages shipped as untranspiled ESM/JSX that Jest must run through Babel, on top of the ones
 * jest-expo already allows (react-native*, expo*, @expo*, ...). `.pnpm` keeps the isolated store
 * reachable; the second `node_modules/<name>` segment of each path is matched against the list.
 */
const TRANSPILED_PACKAGES = [
  '.pnpm',
  'react-native',
  '@react-native',
  '@react-native-community',
  'expo',
  '@expo',
  'react-navigation',
  '@react-navigation',
  'standard-navigation',
  'nativewind',
  '@shopify',
];

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Reanimated 4's resolver (web fallbacks for Worklets), corrected for pnpm store paths.
  resolver: '<rootDir>/jest/resolver.js',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.test.tsx'],
  transformIgnorePatterns: [
    `/node_modules/(?!(${TRANSPILED_PACKAGES.join('|')}))`,
    ...expoPreset.transformIgnorePatterns.slice(1),
  ],
  moduleNameMapper: {
    ...hiddenDependencyMappings,
    // Skia's own Jest setup needs CanvasKit WASM; components that draw with Skia are not under
    // test here, so a no-op stand-in keeps the design system importable.
    '^@shopify/react-native-skia$': '<rootDir>/jest/mocks/react-native-skia.js',
  },
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}', '!src/app/**'],
};
