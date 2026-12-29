import { defineConfig } from 'vitest/config';
import { vitePlugin } from './tools/hook.mjs';

export default defineConfig({
  plugins: [vitePlugin() as never],
  base: './',
  build: { outDir: 'dist/page', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: ['..'] } },
  test: { include: ['test/**/*.test.ts'] },
});
