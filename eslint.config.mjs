// ESLint flat config — enforces AGENTS.md.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import vitest from '@vitest/eslint-plugin';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import prettier from 'eslint-config-prettier';

// Logs carry IDs only — no email, phone or name, as a key or a member access.
const personalField = '/^(email|phone|phoneNumber|displayName|name|fullName|firstName|lastName)$/';
const logCall = 'CallExpression[callee.object.name=/^(logger|console)$/]';
const noPersonalDataInLogs = [
  `${logCall} Property[key.name=${personalField}]`,
  `${logCall} Property[key.value=${personalField}]`,
  `${logCall} MemberExpression[property.name=${personalField}]`,
].map((selector) => ({
  selector,
  message: 'No email, phone or name in logs — log IDs only.',
}));
// All server logging goes through `logger.*`, so the rule above sees it.
const loggerNamedImports = {
  name: 'firebase-functions/logger',
  importNames: ['log', 'info', 'debug', 'warn', 'error', 'write'],
  message: "Use `import { logger } from 'firebase-functions'` and call logger.*.",
};
// defence in depth (Rules are the barrier): no write call even through a namespace import.
const noClientWriteCalls = {
  selector:
    'MemberExpression[property.name=/^(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)$/]',
  message: 'The client never writes to Firestore — call a callable.',
};
// region, site origin and database ID come from config modules only.
const noConfigLiterals = {
  selector:
    'Literal[value=/shift-?grid(-[a-z0-9]+)?\\.web\\.app|me-west1|europe-west1|\\(default\\)/]',
  message: 'Region, site origin and database ID come from the config module (AGENTS.md).',
};
// The literals are allowed only where they are defined (and in this file, which names them in the rule).
const configModules = ['web/src/config.ts', 'functions/src/config.ts', 'eslint.config.mjs'];
const clientWrites = ['setDoc', 'updateDoc', 'addDoc', 'deleteDoc', 'writeBatch', 'runTransaction'];
/** The code held to the function and file length limits. */
const lengthLimitedFolders = [
  'packages/rules/src/**',
  'functions/src/**',
  'web/src/**',
  'scripts/**',
  'e2e/**',
];
/** Tests and their helpers, held to the file limit only. */
const testFiles = [
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.test.mjs',
  'functions/test/**',
  'e2e/tests/**',
];
const FILE_LIMIT = ['error', { max: 300, skipBlankLines: true, skipComments: true }];
const hebcalOnlyInHolidays = {
  group: ['@hebcal/*'],
  message: '@hebcal/* only inside functions/src/holidays/ (GPL).',
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'functions/lib/**',
      'functions/lib-load/**',
      '**/coverage/**',
      '**/dev-dist/**',
      'docs/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  comments.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      'no-console': 'error',
      'no-restricted-syntax': ['error', ...noPersonalDataInLogs, noConfigLiterals],
      'no-restricted-imports': [
        'error',
        { paths: [loggerNamedImports], patterns: [hebcalOnlyInHolidays] },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',
      // AGENTS.md: `type` for data shapes.
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/explicit-module-boundary-types': 'error' },
  },
  // Plain JS (scripts, configs): no type information.
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      parserOptions: { projectService: false, program: null },
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    files: ['scripts/**', 'e2e/*.mjs'],
    rules: { 'no-console': 'off', 'no-restricted-syntax': ['error', ...noPersonalDataInLogs] },
  },
  { files: configModules, rules: { 'no-restricted-syntax': ['error', ...noPersonalDataInLogs] } },
  // packages/rules is pure: no runtime imports.
  {
    files: ['packages/rules/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'firebase',
                'firebase/*',
                'firebase-admin',
                'firebase-admin/*',
                'firebase-functions',
                'firebase-functions/*',
                'react',
                'react/*',
                'react-dom',
                'node:*',
                '@hebcal/*',
              ],
              message: 'packages/rules imports no runtime (AGENTS.md).',
            },
          ],
        },
      ],
    },
  },
  // web: never firebase-admin, never a client write.
  {
    files: ['web/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'firebase/firestore',
              importNames: clientWrites,
              message: 'The client never writes to Firestore — call a callable.',
            },
            {
              name: 'firebase/firestore/lite',
              importNames: clientWrites,
              message: 'The client never writes to Firestore — call a callable.',
            },
          ],
          patterns: [
            {
              group: ['firebase-admin', 'firebase-admin/*'],
              message: 'web never imports firebase-admin.',
            },
            {
              group: ['firebase/database', 'firebase/storage'],
              message: 'Not used (Firestore only); the client never writes.',
            },
            hebcalOnlyInHolidays,
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...noPersonalDataInLogs,
        noConfigLiterals,
        noClientWriteCalls,
      ],
    },
  },
  {
    files: ['web/src/config.ts'],
    rules: { 'no-restricted-syntax': ['error', ...noPersonalDataInLogs, noClientWriteCalls] },
  },
  {
    files: ['web/**/*.tsx'],
    ...jsxA11y.flatConfigs.strict,
  },
  {
    files: ['web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['functions/src/holidays/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // At most 15 code lines per function and 300 per file, blank and comment lines not counted.
    files: lengthLimitedFolders,
    ignores: testFiles,
    rules: {
      'max-lines-per-function': ['error', { max: 15, skipBlankLines: true, skipComments: true }],
      'max-lines': FILE_LIMIT,
    },
  },
  {
    files: testFiles,
    rules: { 'max-lines': FILE_LIMIT },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/*.test.mjs', '**/test/**'],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/expect-expect': [
        'error',
        { assertFunctionNames: ['expect', 'expectAccess', 'assertFails', 'assertSucceeds'] },
      ],
    },
  },
  prettier,
);
