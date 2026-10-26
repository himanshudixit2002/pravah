const path = require('node:path');

/**
 * pnpm installs packages in isolation, so `babel-preset-expo` (a dependency of `expo`, not of this
 * app) is resolved from the `expo` package rather than by name.
 */
const expoDir = path.dirname(require.resolve('expo/package.json'));
const babelPresetExpo = require.resolve('babel-preset-expo', { paths: [expoDir] });
const appSourceDir = path.join(__dirname, 'src') + path.sep;

/**
 * Babel resolves plugin names listed inside a preset from the config that included the preset,
 * i.e. from this app, where pnpm hides the preset's own dependencies. NativeWind's preset (it
 * re-exports react-native-css-interop's) names `@babel/plugin-transform-react-jsx` and
 * `react-native-reanimated/plugin`; this wrapper resolves those names from css-interop's own
 * directory and otherwise returns the preset unchanged.
 */
function nativewindPreset() {
  const presetFile = require.resolve('nativewind/babel');
  const preset = require(presetFile);
  const interopDir = path.dirname(
    require.resolve('react-native-css-interop/babel', { paths: [path.dirname(presetFile)] }),
  );
  const resolveName = (name) => require.resolve(name, { paths: [interopDir] });
  return (api, options) => {
    const config = preset(api, options);
    return {
      ...config,
      plugins: (config.plugins ?? []).map((plugin) => {
        if (typeof plugin === 'string') return resolveName(plugin);
        if (Array.isArray(plugin) && typeof plugin[0] === 'string') {
          return [resolveName(plugin[0]), ...plugin.slice(1)];
        }
        return plugin;
      }),
    };
  };
}

/**
 * - `jsxImportSource: 'nativewind'` + the NativeWind preset turn `className` into styles.
 * - The Reanimated 4 / Worklets plugin is added by babel-preset-expo itself whenever
 *   `react-native-worklets/plugin` resolves, so it is not listed here.
 * - React Compiler (enabled with `experiments.reactCompiler` in app.config.ts) runs on this app's
 *   own source only; the workspace design system drives Reanimated shared values with `.value`,
 *   which the compiler cannot memoise safely.
 */
module.exports = function babelConfig(api) {
  api.cache(true);
  return {
    presets: [
      [
        babelPresetExpo,
        {
          jsxImportSource: 'nativewind',
          'react-compiler': {
            sources: (filename) => filename.startsWith(appSourceDir),
          },
        },
      ],
      nativewindPreset(),
    ],
  };
};
