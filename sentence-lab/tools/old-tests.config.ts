// The old engine's own tests, with the new reader in it: LAB_MODE=both (the default) or new.
//   npm ci --prefix ../omnes-res && npm run test:old
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { vitePlugin } from './hook.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('../../omnes-res', import.meta.url)),
  plugins: [vitePlugin() as never],
  test: { include: ['src/engine/**/*.test.ts'], setupFiles: [fileURLToPath(new URL('./old-tests.setup.ts', import.meta.url))], testTimeout: 60000 },
});
