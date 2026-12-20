import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Build identity shown in the sidebar/login. Best-effort: Vercel's clone may
// lack tags, in which case the package.json version is used.
const git = (...args) => {
  try {
    return execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null
  } catch {
    return null
  }
}
const commit = (process.env.VERCEL_GIT_COMMIT_SHA || git('rev-parse', 'HEAD') || '').slice(0, 7)
const pkgVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
const tag = (process.env.VITE_APP_VERSION || git('describe', '--tags', '--abbrev=0') || pkgVersion || '').replace(/^v/, '')

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(tag),
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // automation-ui is a separate Playwright suite that runs against a deployed environment
    exclude: ['**/node_modules/**', '**/dist/**', 'automation-ui/**'],
    setupFiles: ['./src/test/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'html', 'json-summary'],
      include: ['src/**'],
      exclude: [
        'src/**/*.test.{js,jsx}',
        'src/test/**',
        'src/main.jsx',
      ],
      // Thresholds sit a few points below the measured baseline
      // (91.8 / 86.5 / 87.0 / 93.0 stmts / branches / funcs / lines) so this is a
      // real regression gate: CI fails if coverage meaningfully drops. They were
      // lowered when happy-path page tests moved to the live UI suite
      // (automation-ui/COVERAGE.md); never lower them to get a PR through.
      thresholds: {
        statements: 88,
        branches: 83,
        functions: 83,
        lines: 89,
      },
    },
  },
})
