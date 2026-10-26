const expoConfig = require('eslint-config-expo/flat');

/**
 * eslint-config-expo's flat config, then the repository rules (strict type-checked TypeScript,
 * React hooks, boundaries on workspace imports) on top. Both register the `react`, `react-hooks`
 * and `@typescript-eslint` plugins at the same versions but from different install paths, and
 * flat config refuses two objects under one plugin name, so Expo's copies are dropped and the
 * repository's instances are registered for every file, where Expo's rules expect them.
 */
const SHARED_PLUGINS = ['react', 'react-hooks', '@typescript-eslint'];

function withoutSharedPlugins(configs) {
  return configs.map((config) => {
    if (!config.plugins) return config;
    const plugins = Object.fromEntries(
      Object.entries(config.plugins).filter(([name]) => !SHARED_PLUGINS.includes(name)),
    );
    return { ...config, plugins };
  });
}

/** CommonJS files that Metro, Babel, Jest and Tailwind load with `require`. */
const NODE_CONFIG_FILES = [
  'babel.config.js',
  'metro.config.js',
  'jest.config.js',
  'tailwind.config.js',
  'eslint.config.js',
  'jest/**/*.js',
  'config/**/*.js',
];

module.exports = (async () => {
  const { reactConfig } = await import('@pravah/config/eslint');
  const repositoryConfig = await reactConfig({ tsconfigRootDir: __dirname, native: true });
  const sharedPlugins = Object.fromEntries(
    repositoryConfig.flatMap((config) =>
      Object.entries(config.plugins ?? {}).filter(([name]) => SHARED_PLUGINS.includes(name)),
    ),
  );
  return [
    { ignores: ['.expo/**', 'android/**', 'ios/**', 'dist/**', 'coverage/**', 'expo-env.d.ts'] },
    { plugins: sharedPlugins },
    ...withoutSharedPlugins(expoConfig),
    ...repositoryConfig,
    {
      // eslint-plugin-react's `detect` calls `context.getFilename()`, which ESLint 10 removed;
      // the installed React version is stated instead (keep in step with package.json).
      settings: { react: { version: '19.3.0' } },
    },
    {
      files: NODE_CONFIG_FILES,
      languageOptions: {
        sourceType: 'commonjs',
        globals: {
          require: 'readonly',
          module: 'writable',
          __dirname: 'readonly',
          process: 'readonly',
        },
      },
      rules: { '@typescript-eslint/no-require-imports': 'off' },
    },
    {
      files: ['scripts/**/*.mjs'],
      languageOptions: { sourceType: 'module' },
    },
    {
      files: ['jest.setup.ts', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
      languageOptions: {
        globals: {
          jest: 'readonly',
          describe: 'readonly',
          it: 'readonly',
          test: 'readonly',
          expect: 'readonly',
          beforeEach: 'readonly',
          afterEach: 'readonly',
          beforeAll: 'readonly',
          afterAll: 'readonly',
        },
      },
    },
  ];
})();
