import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.wrangler', '.claude', 'playwright-report', 'test-results', 'worker-configuration.d.ts']),
  {
    // The React app.
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
  },
  {
    // The Worker, code shared with the browser, and the Worker tests.
    files: ['worker/**/*.ts', 'shared/**/*.ts', 'test/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.serviceworker },
    rules: {
      // Tests poke at private Durable Object internals and raw WebSocket payloads.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    // Playwright tests and tooling configs (Node).
    files: ['e2e/**/*.ts', 'smoke/**/*.ts', '*.ts', 'scripts/**/*.mjs', '*.js'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
  },
])
