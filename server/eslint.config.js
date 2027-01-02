const js = require('@eslint/js');
const globals = require('globals');
const { defineConfig, globalIgnores } = require('eslint/config');

module.exports = defineConfig([
    // automation-api is its own TypeScript project with its own checks.
    globalIgnores(['coverage', 'automation-api', 'test-results', 'playwright-report']),
    {
        files: ['**/*.js'],
        extends: [js.configs.recommended],
        languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
        rules: {
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
        },
    },
    {
        // Size guard rails for application code: warnings, so they show the debt without failing CI.
        files: ['app.js', 'controllers/**', 'services/**', 'utils/**', 'middleware/**', 'config/**'],
        rules: {
            complexity: ['warn', 20],
            'max-lines-per-function': ['warn', { max: 100, skipBlankLines: true, skipComments: true }],
            'max-lines': ['warn', { max: 400, skipBlankLines: true, skipComments: true }],
        },
    },
]);
