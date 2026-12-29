// The score command as one file, dist/score.mjs. It reads the parser's model from model/, next to dist/.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { esbuildPlugin } from './hook.mjs';
await build({ entryPoints: ['src/score.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: 'dist/score.mjs', logLevel: 'warning', plugins: [esbuildPlugin(readFile)] });
