import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      // __APP_*__ are build-time constants injected by vite.config.js `define`
      globals: { ...globals.browser, __APP_VERSION__: 'readonly', __APP_COMMIT__: 'readonly', __APP_BUILT_AT__: 'readonly' },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
      // A local that reuses an imported helper's name breaks the call above it (errorMessage = errorMessage(…)).
      'no-shadow': ['error', { builtinGlobals: false }],
    },
  },
  {
    // Size guard rails for application code: warnings, so they show the debt without failing CI.
    files: ['src/**/*.{js,jsx}'],
    ignores: ['src/test/**', 'src/**/*.test.{js,jsx}'],
    rules: {
      complexity: ['warn', 20],
      'max-lines-per-function': ['warn', { max: 150, skipBlankLines: true, skipComments: true }],
      'max-lines': ['warn', { max: 400, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // Build config runs in Node (process.env for Vercel's commit SHA)
    files: ['vite.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Test files: Node globals (process, global) are available and helper modules may export non-components
    files: ['src/test/**/*.{js,jsx}', 'src/**/*.test.{js,jsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'react-refresh/only-export-components': 'off',
      // Probe components deliberately capture context values into outer variables for assertions
      'react-hooks/immutability': 'off',
      'react-hooks/globals': 'off',
    },
  },
])
