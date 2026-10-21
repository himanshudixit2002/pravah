import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';
import importX from 'eslint-plugin-import-x';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

const IGNORES = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/.expo/**',
  '**/coverage/**',
  '**/.turbo/**',
  '**/*.d.ts',
  '**/database.types.ts',
];

/** Rules every TypeScript file in the repo obeys. Zero warnings is enforced by `--max-warnings 0`. */
const strictTypescriptRules = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/ban-ts-comment': [
    'error',
    { 'ts-ignore': true, 'ts-expect-error': 'allow-with-description' },
  ],
  '@typescript-eslint/no-non-null-assertion': 'error',
  '@typescript-eslint/consistent-type-imports': [
    'error',
    { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
  ],
  '@typescript-eslint/no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
  ],
  '@typescript-eslint/explicit-module-boundary-types': 'off',
  '@typescript-eslint/no-floating-promises': 'error',
  '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
  '@typescript-eslint/switch-exhaustiveness-check': 'error',
  '@typescript-eslint/no-unnecessary-condition': 'off',
  '@typescript-eslint/restrict-template-expressions': 'off',
  '@typescript-eslint/no-empty-object-type': 'off',
  'no-console': ['error', { allow: ['warn', 'error'] }],
  'no-debugger': 'error',
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'prefer-const': 'error',
  'no-var': 'error',
  'object-shorthand': 'error',
  'no-restricted-syntax': [
    'error',
    {
      selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
      message: 'Use the RandomnessSource port instead of Math.random.',
    },
  ],
  'import-x/no-relative-packages': 'error',
  'import-x/no-duplicates': 'error',
  'import-x/first': 'error',
  'import-x/newline-after-import': 'error',
};

/** Imports that reach into another workspace package's internals are forbidden everywhere. */
const noDeepWorkspaceImports = {
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        {
          group: ['@pravah/*/src/*', '@pravah/*/src', '@pravah/*/dist/*'],
          message: 'Import another package only through its public entry (@pravah/<name>).',
        },
      ],
    },
  ],
};

function baseBlocks({ tsconfigRootDir, extraGlobals = {} }) {
  return [
    { ignores: IGNORES },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
        globals: { ...globals.es2022, ...extraGlobals },
      },
      plugins: { 'import-x': importX },
      settings: {
        'import-x/resolver': { typescript: true, node: true },
      },
      rules: { ...strictTypescriptRules, ...noDeepWorkspaceImports },
    },
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      ...tseslint.configs.disableTypeChecked,
    },
    {
      files: ['**/*.test.ts', '**/*.test.tsx', '**/tests/**'],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/unbound-method': 'off',
        'no-restricted-syntax': 'off',
      },
    },
    prettier,
  ];
}

/**
 * Config for a plain library package (kernel, events, design-tokens, testing).
 * @param {{ tsconfigRootDir: string }} options
 */
export function libraryConfig(options) {
  return tseslint.config(...baseBlocks(options));
}

/**
 * Config for a bounded-context module. Enforces Clean Architecture layering:
 *   presentation -> application -> domain; infrastructure implements domain ports.
 * The domain layer may import only @pravah/kernel, @pravah/events and its own files.
 * @param {{ tsconfigRootDir: string }} options
 */
export function moduleConfig(options) {
  return tseslint.config(
    ...baseBlocks(options),
    {
      files: ['src/**/*.ts'],
      plugins: { boundaries },
      settings: {
        'boundaries/include': ['src/**/*.ts'],
        'boundaries/ignore': ['**/*.test.ts'],
        'boundaries/elements': [
          { type: 'domain', pattern: 'src/domain/**', mode: 'full' },
          { type: 'contracts', pattern: 'src/contracts/**', mode: 'full' },
          { type: 'application', pattern: 'src/application/**', mode: 'full' },
          { type: 'infrastructure', pattern: 'src/infrastructure/**', mode: 'full' },
          { type: 'public', pattern: 'src/index.ts', mode: 'full' },
        ],
      },
      rules: {
        'boundaries/no-unknown-files': 'error',
        'boundaries/element-types': [
          'error',
          {
            default: 'disallow',
            message: '${file.type} may not import ${dependency.type} (${dependency.source})',
            rules: [
              { from: ['domain'], allow: ['domain'] },
              { from: ['contracts'], allow: ['contracts', 'domain'] },
              { from: ['application'], allow: ['application', 'domain', 'contracts'] },
              {
                from: ['infrastructure'],
                allow: ['infrastructure', 'application', 'domain', 'contracts'],
              },
              { from: ['public'], allow: ['domain', 'contracts', 'application', 'infrastructure'] },
            ],
          },
        ],
      },
    },
    {
      files: ['src/domain/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                // Anything that is not @pravah/kernel, @pravah/events or a relative path.
                regex: '^(?!@pravah/(kernel|events)$)(?!\\.{1,2}/).+',
                message:
                  'Domain code is framework-free: it may import only @pravah/kernel, @pravah/events and sibling domain files.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/domain/**/*.test.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                regex:
                  '^(?!@pravah/(kernel|events|testing)$)(?!(vitest|fast-check)$)(?!\\.{1,2}/).+',
                message:
                  'Domain tests may import only @pravah/kernel, @pravah/events, @pravah/testing, vitest, fast-check and domain files.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/application/**/*.ts', 'src/contracts/**/*.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@supabase/*',
                  'react',
                  'react-*',
                  'next',
                  'next/*',
                  'expo',
                  'expo-*',
                  '@pravah/*/src/*',
                ],
                message:
                  'Application and contracts layers are runtime-agnostic: no Supabase, React, Next or Expo imports.',
              },
            ],
          },
        ],
      },
    },
  );
}

/**
 * Config for React packages (ui-web, ui-native).
 * @param {{ tsconfigRootDir: string, native?: boolean }} options
 */
export async function reactConfig(options) {
  const [{ default: react }, { default: reactHooks }, { default: jsxA11y }] = await Promise.all([
    import('eslint-plugin-react'),
    import('eslint-plugin-react-hooks'),
    import('eslint-plugin-jsx-a11y'),
  ]);
  return tseslint.config(
    ...baseBlocks({ ...options, extraGlobals: options.native ? {} : globals.browser }),
    {
      files: ['**/*.tsx', '**/*.ts'],
      plugins: {
        react,
        'react-hooks': reactHooks,
        ...(options.native ? {} : { 'jsx-a11y': jsxA11y }),
      },
      settings: { react: { version: 'detect' } },
      rules: {
        ...reactHooks.configs['recommended-latest'].rules,
        'react/jsx-key': 'error',
        'react/self-closing-comp': 'error',
        'react/jsx-no-useless-fragment': 'error',
        ...(options.native ? {} : jsxA11y.flatConfigs.recommended.rules),
      },
    },
  );
}

export { IGNORES };
