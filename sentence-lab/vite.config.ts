import { defineConfig } from 'vitest/config';

export default defineConfig({
  // the English parser's model is the app's own
  publicDir: '../omnes-res/public',
  base: './',
  build: { outDir: 'dist/page', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: ['..'] } },
  test: { include: ['test/**/*.test.ts'] },
});
