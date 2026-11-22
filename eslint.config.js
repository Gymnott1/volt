import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'apps/server/src/generated/**', 'coverage/**', 'assets/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-extraneous-class': 'off',
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Use textContent / DOM APIs (spec §6: XSS).' },
        { property: 'outerHTML', message: 'Use textContent / DOM APIs (spec §6: XSS).' },
        { property: 'insertAdjacentHTML', message: 'Use DOM APIs (spec §6: XSS).' },
        { property: '$queryRawUnsafe', message: 'Prisma only, no raw SQL (spec §6).' },
        { property: '$executeRawUnsafe', message: 'Prisma only, no raw SQL (spec §6).' },
        { property: '$queryRaw', message: 'Prisma only, no raw SQL (spec §6).' },
        { property: '$executeRaw', message: 'Prisma only, no raw SQL (spec §6).' },
      ],
    },
  },
  {
    files: ['apps/client/**/*.ts'],
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
);
