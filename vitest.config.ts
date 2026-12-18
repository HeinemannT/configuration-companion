import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The property mask tests compare against field descriptions read from a BMP
// server. That file is local material; without it these tests are left out.
const maskFixture = existsSync(new URL('./src/lib/__tests__/fixtures/cs-fields.json', import.meta.url));
const maskTests = [
  'src/lib/__tests__/builtin-property-gate.test.ts',
  'src/lib/__tests__/property-mask-values.test.ts',
  'src/objectview/__tests__/property-mask-r23.test.ts',
  'src/objectview/__tests__/property-mask-r25.test.ts',
  'src/objectview/__tests__/property-mask-view.test.ts',
  'src/objectview/window/mask/__tests__/mask-model.test.ts',
];

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/access/**/*.test.js'],
    exclude: ['src/**/integration/**', ...(maskFixture ? [] : maskTests)],
    setupFiles: ['src/test-setup.ts'],
    // A test file that loads the service worker's whole module graph (the
    // message router and every handler) takes several seconds on a busy
    // machine (two runs at once, a build in parallel), more than the 5 s
    // default. 20 s is what a loaded machine needs; a test that hangs still
    // fails. Heavy imports are warmed once per file in beforeAll
    // (src/lib/__tests__/warm-imports.ts), which has its own 60 s.
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // Keep test modules/mocks isolated while letting happy-dom own localStorage.
    // Recent Node versions expose a conflicting experimental browser global.
    pool: 'forks',
    execArgv: process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
      ? ['--no-experimental-webstorage'] : [],
  },
});
