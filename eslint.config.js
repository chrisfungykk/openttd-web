import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'ref/**', 'server/**', '*.config.js', '*.config.ts'],
  },
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // Determinism boundary: src/sim must stay headless and deterministic.
    // No DOM, no three.js, no wall-clock time, no ambient randomness.
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'src/sim is headless: no three.js imports.' },
            { group: ['../render/*', '../ui/*', '../app/*', '**/render/**', '**/ui/**', '**/app/**'], message: 'src/sim must not depend on render/ui/app layers.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'document', message: 'src/sim is headless: no DOM access.' },
        { name: 'window', message: 'src/sim is headless: no DOM access.' },
        { name: 'navigator', message: 'src/sim is headless: no DOM access.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use SimRandom — Math.random breaks determinism.' },
        { object: 'Date', property: 'now', message: 'Use tick counters — Date.now breaks determinism.' },
        { object: 'performance', property: 'now', message: 'Use tick counters — performance.now breaks determinism.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date']",
          message: 'Use tick counters — new Date() breaks determinism.',
        },
      ],
    },
  },
  {
    // Presentation boundary: the pixel widget engine is UI-only. It may read
    // sim state + submit commands via the public sim index, but must not reach
    // into src/sim internals (keeps it swappable + the sim independent of UI).
    files: ['src/ui/pix/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../../sim/*', '../../sim/**', '**/sim/*/**'],
              message:
                'src/ui/pix is presentation-only: import the sim via its public index (../../sim), not internals.',
            },
          ],
        },
      ],
    },
  },
];
