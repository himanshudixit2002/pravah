const path = require('node:path');

/**
 * Packages that build tools inject into the app's own code, although they belong to the tool's
 * dependency tree, not this app's. With pnpm's isolated installs they are not linked under
 * apps/mobile/node_modules, so Metro (extraNodeModules) and Jest (moduleNameMapper) resolve them
 * from the tool that brings them:
 *
 * - `react-native-css-interop`: NativeWind's Babel preset imports its JSX runtime and
 *   `createInteropElement` into every file it transforms.
 * - `@babel/runtime`: babel-preset-expo's runtime transform imports `@babel/runtime/helpers/*`.
 */
const nativewindDir = path.dirname(require.resolve('nativewind/package.json'));
const expoDir = path.dirname(require.resolve('expo/package.json'));

module.exports = {
  'react-native-css-interop': path.dirname(
    require.resolve('react-native-css-interop/babel', { paths: [nativewindDir] }),
  ),
  '@babel/runtime': path.dirname(
    require.resolve('@babel/runtime/package.json', { paths: [expoDir] }),
  ),
};
