// The engine's tests with the new way of reading and building sentences in it: npm run test:new
// READING=both (the default, the setting on New), new, reader or builder (see lab.ts).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['src/engine/**/*.test.ts'], exclude: ['src/engine/sentence/**'], setupFiles: ['src/engine/sentence/all-tests.setup.ts'], testTimeout: 60000 },
});
