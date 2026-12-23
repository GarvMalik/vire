import js from '@eslint/js'
import jsxA11y from 'eslint-plugin-jsx-a11y-x'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const only = (patterns, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
})

export default tseslint.config(
  { ignores: ['.output', '.nitro', '.tanstack', 'node_modules', 'src/routeTree.gen.ts', '.claude', 'src/db/migrations', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // TanStack Router throws redirect() and notFound(), which are not Error objects.
      '@typescript-eslint/only-throw-error': 'off',
    },
  },
  { files: ['tests/**'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: globals.node } },
  {
    files: ['src/**/*.tsx'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'jsx-a11y-x': jsxA11y, 'react-hooks': reactHooks },
    rules: { ...jsxA11y.configs.strict.rules, ...reactHooks.configs.recommended.rules },
  },
  {
    // Scheduling is pure: no clock, database, server or interface (CLAUDE.md rule 3).
    files: ['src/lib/srs/**'],
    rules: {
      ...only(['~/db/*', '~/server/*', '~/components/*', '~/routes/*', 'react', 'drizzle-orm*', '@libsql/*', 'node:*'], 'src/lib/srs is pure. Pass data and time in.'),
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Pass the time in.' },
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'Pass the time in.' },
        { selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']", message: 'Scheduling must be repeatable.' },
      ],
    },
  },
  {
    files: ['src/components/**'],
    rules: only(['~/db/*', '~/lib/srs/*', '~/lib/ai/*', '**/*.server'], 'Components use ~/lib/shared and server functions only.'),
  },
  {
    files: ['src/lib/shared/**'],
    rules: only(['~/db/*', '~/server/*', '~/lib/srs/*', '~/lib/ai/*', '~/lib/nlp/*', '~/components/*'], 'Shared contracts depend on nothing else in the app.'),
  },
)
