/**
 * ESLint flat config. ESLint is run through npx with no local install (`npm run lint`),
 * so its bundled packages are resolved relative to the ESLint binary, not this folder.
 */
import { createRequire } from 'node:module';

const require = createRequire(process.argv[1]);
const js = require('@eslint/js');
const globals = require('globals');

export default [
  { ignores: ['data/**', 'outputs/**', 'docs/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node }
    },
    rules: {
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      curly: ['error', 'multi-line'],
      'prefer-arrow-callback': 'error',
      'object-shorthand': ['error', 'always']
    }
  }
];
