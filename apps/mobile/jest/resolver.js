const path = require('node:path');

/**
 * Reanimated 4's Jest resolver (react-native-reanimated/jest/resolver) with one fix for pnpm.
 *
 * Upstream picks the web build of Worklets whenever the requesting directory *contains* the text
 * "react-native-worklets". In pnpm's store Reanimated lives under
 * `react-native-reanimated@4.7.1_react-native-worklets@0.13.0_.../`, so every Reanimated file
 * matched and Jest loaded Reanimated's browser build, which needs `document`. Here the check is
 * on the package directory itself. The web-only list is upstream's (keep it in step when
 * upgrading Reanimated).
 */
const WEB_ONLY_IN_JEST = new Set([
  'initializers',
  'mutables',
  'mappers',
  'ConfigHelper',
  'UpdateLayoutAnimations',
  'useAnimatedRef',
  'useAnimatedStyle',
  'WorkletEventHandler',
  'JSPropsUpdater',
  'updateProps',
  'util',
  'css/component/AnimatedComponent',
]);

function insidePackage(directory, name) {
  const normalised = `${directory.split(path.sep).join('/')}/`;
  return normalised.includes(`/node_modules/${name}/`);
}

function withoutNativeExtensions(options) {
  return {
    ...options,
    extensions: options.extensions?.filter((extension) => !extension.includes('native')),
  };
}

/** @type {import('jest-resolve').SyncResolver} */
module.exports = (request, options) => {
  const basename = request.split('/').pop();
  const webOnly = [...WEB_ONLY_IN_JEST].some((entry) =>
    entry.includes('/') ? request.endsWith(entry) : basename === entry,
  );
  if (
    request.startsWith('.') &&
    webOnly &&
    insidePackage(options.basedir, 'react-native-reanimated')
  ) {
    return options.defaultResolver(request, withoutNativeExtensions(options));
  }
  const worklets =
    insidePackage(options.basedir, 'react-native-worklets') ||
    request === 'react-native-worklets' ||
    request.startsWith('react-native-worklets/');
  return options.defaultResolver(request, worklets ? withoutNativeExtensions(options) : options);
};
