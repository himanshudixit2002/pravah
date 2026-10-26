const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const hiddenDependencies = require('./config/hidden-dependencies');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Imports that NativeWind's and Expo's Babel presets add to app code (see the file for why).
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, ...hiddenDependencies };

// Expo already watches every pnpm workspace package; keep `packages/` explicit so a change to the
// workspace detection can never stop Metro from seeing the shared TypeScript sources (ADR-0011).
config.watchFolders = Array.from(
  new Set([...(config.watchFolders ?? []), path.join(workspaceRoot, 'packages')]),
);

module.exports = withNativeWind(config, {
  input: './src/global.css',
  // Tailwind's default spacing is rem-based (h-11 = 2.75rem). The token scale is a 4pt grid, so
  // 1rem must be 16pt (NativeWind's native default is 14, which would make h-11 38.5pt, not 44).
  inlineRem: 16,
  // nativewind-env.d.ts is committed; Metro must not rewrite tsconfig.json during a build.
  disableTypeScriptGeneration: true,
});
