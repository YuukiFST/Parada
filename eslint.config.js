import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'docs/',
      'fixtures/',
      'dist/',
      'dev-dist/',
      'public/data/',
      'node_modules/',
      'e2e/.dist/',
      'e2e/.dist-*/',
      'e2e/.results/',
      'e2e/.results-*/',
      'e2e/.pw-*.config.ts',
      'e2e/specs/zz-*',
      'scripts/eval/.tmp/',
      '.wrangler/',
      '.cache/',
      'test-results/',
      '.perf/.dist/',
      '.perf/.dist-fakes/',
      '.perf/.dist-data/',
      '.perf/runs/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser } },
  },
  // Promise rules with types (decision 0031, docs/EVIDENCIAS.md): a dropped or misused promise in app
  // code is an error; `void` marks an intended fire-and-forget.
  {
    files: ['src/**/*.{ts,tsx}', 'functions/**/*.ts'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    files: [
      'scripts/**',
      'vite.config.ts',
      'eslint.config.js',
      'gate.mjs',
      'e2e/**',
      '.perf/**',
      'evals/**',
    ],
    languageOptions: { globals: { ...globals.node } },
  },
);
