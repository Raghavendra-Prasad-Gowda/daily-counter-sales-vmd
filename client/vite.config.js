import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true,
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
      // (96.1 / 88.6 / 92.1 / 97.6 stmts / branches / funcs / lines) so this is a
      // real regression gate: CI fails if coverage meaningfully drops.
      thresholds: {
        statements: 92,
        branches: 82,
        functions: 86,
        lines: 93,
      },
    },
  },
})
