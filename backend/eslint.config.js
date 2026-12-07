// ESLint flat config (run: npm run lint). Correctness rules only.
// Operational logging goes through console on purpose (startup, database
// events and the error handler's redacted entries), so no-console is off.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_|^next$', varsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    // These tests strip ANSI colour codes (ESC = \x1b) from Morgan's output on purpose.
    files: ['test/logging.test.js'],
    rules: { 'no-control-regex': 'off' },
  },
];
