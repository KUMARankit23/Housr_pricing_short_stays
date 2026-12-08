import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Run the unit tests in a time zone that is NOT India time, so any code that
// silently depends on the browser's local zone (instead of Asia/Kolkata) fails here.
process.env.TZ = 'America/Los_Angeles'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // analytics.test.ts is a node:test suite run by `npm test` through Vite SSR + node --test.
    exclude: ['src/lib/__tests__/analytics.test.ts', 'node_modules/**', 'e2e/**', 'dist/**'],
    css: false,
    restoreMocks: true,
    testTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/__tests__/**',
        'src/test/**',
        'src/main.tsx',
        'src/vite-env.d.ts',
        'src/types/**'
      ],
      reporter: ['text', 'text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      thresholds: {
        lines: 70,
        'src/lib/**': { lines: 80 }
      }
    }
  }
})
