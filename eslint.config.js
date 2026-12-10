/** ESLint flat config. Install the dev tools with `npm install`, then run `npm run lint`. */
import js from '@eslint/js';
import globals from 'globals';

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
